const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

let onlineMentionModule = null;
try { onlineMentionModule = require('./online_mention.js'); } catch (e) { onlineMentionModule = null; }

const OWNER_ID = "1567749813993345142";
const DATA_FILE = path.join(__dirname, '../raid_lines_data.json');
const DEFAULT_MAX_LINES = 50;
const RESERVE_COOLDOWN_MS = 10 * 1000; // 10 ثواني بين كل حجز لاين ذاتي

// ───────────────────────── التخزين ─────────────────────────

let store = {};
try {
    if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
} catch (e) {
    console.error('خطأ في قراءة ملف اللاينات:', e.message);
}

function persist() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 4), 'utf8');
    } catch (e) {
        console.error('خطأ في حفظ ملف اللاينات:', e.message);
    }
}

function getGuild(gid) {
    if (!store[gid]) {
        store[gid] = { clanName: 'Clan', maxLines: DEFAULT_MAX_LINES, lines: {}, channelId: null, messageId: null };
    }
    if (!store[gid].lines) store[gid].lines = {};
    if (!store[gid].maxLines) store[gid].maxLines = DEFAULT_MAX_LINES;
    return store[gid];
}

// ───────────────────────── الصلاحيات ─────────────────────────

function isManager(member) {
    if (!member) return false;
    if (member.id === OWNER_ID) return true;
    return member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

// ───────────────────────── حالة الذاكرة ─────────────────────────

const reserveCooldowns = new Map();       // userId -> آخر وقت حجز ذاتي
const duty = new Map();                   // guildId -> Map(userId -> { lineNumber, startedAt })
const roundTotals = new Map();            // guildId -> Map(userId -> totalMs متراكم بهذا الدور)

function getDutyMap(gid) {
    if (!duty.has(gid)) duty.set(gid, new Map());
    return duty.get(gid);
}
function getRoundMap(gid) {
    if (!roundTotals.has(gid)) roundTotals.set(gid, new Map());
    return roundTotals.get(gid);
}

// ───────────────────────── أدوات اللاينات ─────────────────────────

function findUserLine(g, userId) {
    for (const [num, val] of Object.entries(g.lines)) {
        if (val && val.userId === userId) return num;
    }
    return null;
}

function pad2(n) {
    return String(n).padStart(2, '0');
}

function buildLinesEmbed(guild, g) {
    const lines = [];
    for (let i = 1; i <= g.maxLines; i++) {
        const val = g.lines[String(i)];
        let content = '';
        if (val) {
            if (val.userId) content = `<@${val.userId}>`;
            else if (val.name) content = val.name;
        }
        lines.push(`▸ Q${pad2(i)} --${content ? ' ' + content : ''}`);
        if (i % 10 === 0 && i !== g.maxLines) {
            lines.push('');
            lines.push('--- --- --- --- --- --- --- ---');
            lines.push('');
        }
    }
    return new EmbedBuilder()
        .setColor(0xED4245)
        .setTitle(`🔥 RAID LINES [${g.clanName}] 🔥`)
        .setDescription('--- --- --- --- --- --- --- ---\n\n' + lines.join('\n'));
}

// يحدّث رسالة اللاينات المحفوظة (لو موجودة)، وإلا ما يسوي شي
async function refreshLinesMessage(guild, g) {
    if (!g.channelId || !g.messageId) return;
    try {
        const channel = guild.channels.cache.get(g.channelId) || await guild.channels.fetch(g.channelId).catch(() => null);
        if (!channel) return;
        const msg = await channel.messages.fetch(g.messageId).catch(() => null);
        if (!msg) return;
        await msg.edit({ embeds: [buildLinesEmbed(guild, g)] }).catch(() => {});
    } catch (e) {}
}

function fmtDuration(ms) {
    const totalMin = Math.max(0, Math.round(ms / 60000));
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h === 0) return `${m} دقيقة`;
    return `${h} ساعة و ${m} دقيقة`;
}

// ───────────────────────── المعالج ─────────────────────────

async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;

    const rawTrim = message.content.trim();
    const guild = message.guild;
    const g = getGuild(guild.id);

    // ───── !lines : يرسل/يحدّث رسالة اللاينات بهذا الروم (للإدارة) ─────
    if (/^!lines$/i.test(rawTrim)) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const msg = await message.channel.send({ embeds: [buildLinesEmbed(guild, g)] }).catch(() => null);
        if (msg) {
            g.channelId = message.channelId;
            g.messageId = msg.id;
            persist();
        }
        return true;
    }

    // ───── !lines-clan الاسم : تغيير اسم الكلان بعنوان القائمة (للإدارة) ─────
    const clanMatch = rawTrim.match(/^!lines-clan\s+(.+)$/i);
    if (clanMatch) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        g.clanName = clanMatch[1].trim().slice(0, 50);
        persist();
        await refreshLinesMessage(guild, g);
        await message.reply({ content: `✅ | صار اسم الكلان بالقائمة: **${g.clanName}**`, allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // ───── !lines-reset : تفريغ كل اللاينات (للإدارة) ─────
    if (/^!lines-reset$/i.test(rawTrim)) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        g.lines = {};
        persist();
        await refreshLinesMessage(guild, g);
        await message.reply({ content: '✅ | تم تفريغ كل اللاينات.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // ───── أوامر q (حجز/تعديل اللاينات) ─────
    // q @user : إزالة عضو من أي لاين يحتله (إدارة)
    let m = rawTrim.match(/^q\s+<@!?(\d+)>$/i);
    if (m) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const targetId = m[1];
        const line = findUserLine(g, targetId);
        if (!line) {
            await message.reply({ content: '❌ | هذا العضو ما عنده لاين محجوز.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        delete g.lines[line];
        persist();
        await refreshLinesMessage(guild, g);
        await message.reply({ content: `✅ | تم إزالة <@${targetId}> من لاين Q${pad2(line)}.`, allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // qN @user : تعيين عضو بلاين معيّن (إدارة)
    m = rawTrim.match(/^q(\d{1,3})\s+<@!?(\d+)>$/i);
    if (m) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const num = parseInt(m[1], 10);
        const targetId = m[2];
        if (num < 1 || num > g.maxLines) {
            await message.reply({ content: `❌ | رقم اللاين لازم يكون بين 1 و ${g.maxLines}.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const oldLine = findUserLine(g, targetId);
        if (oldLine) delete g.lines[oldLine]; // يشيله من لاينه القديم تلقائياً
        g.lines[String(num)] = { userId: targetId };
        persist();
        await refreshLinesMessage(guild, g);
        await message.reply({ content: `✅ | <@${targetId}> صار بلاين Q${pad2(num)}.`, allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // qN name : تعيين اسم نصي للاين (إدارة، بدون منشن عضو حقيقي)
    m = rawTrim.match(/^q(\d{1,3})\s+(.+)$/i);
    if (m) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const num = parseInt(m[1], 10);
        const name = m[2].trim().slice(0, 100);
        if (num < 1 || num > g.maxLines) {
            await message.reply({ content: `❌ | رقم اللاين لازم يكون بين 1 و ${g.maxLines}.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        g.lines[String(num)] = { name };
        persist();
        await refreshLinesMessage(guild, g);
        await message.reply({ content: `✅ | لاين Q${pad2(num)} صار باسم: **${name}**`, allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // qN : حجز ذاتي (أي عضو)
    m = rawTrim.match(/^q(\d{1,3})$/i);
    if (m) {
        const num = parseInt(m[1], 10);
        if (num < 1 || num > g.maxLines) {
            await message.reply({ content: `❌ | رقم اللاين لازم يكون بين 1 و ${g.maxLines}.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        const last = reserveCooldowns.get(message.author.id) || 0;
        const now = Date.now();
        if (message.author.id !== OWNER_ID && now - last < RESERVE_COOLDOWN_MS) {
            const left = Math.ceil((RESERVE_COOLDOWN_MS - (now - last)) / 1000);
            await message.reply({ content: `⏳ | انتظري ${left} ثانية قبل ما تحجزين لاين ثاني.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        const occupant = g.lines[String(num)];
        if (occupant && occupant.userId && occupant.userId !== message.author.id) {
            await message.reply({ content: `❌ | لاين Q${pad2(num)} محجوز من قبل عضو ثاني.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        if (occupant && occupant.name) {
            await message.reply({ content: `❌ | لاين Q${pad2(num)} محجوز من الإدارة باسم: ${occupant.name}.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        if (occupant && occupant.userId === message.author.id) {
            await message.reply({ content: `✅ | أنتِ محجوزة بلاين Q${pad2(num)} بالفعل.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        reserveCooldowns.set(message.author.id, now);

        // يشيلها من لاينها القديم تلقائياً (بضغطة وحدة، بدون خطوة ثانية)
        const oldLine = findUserLine(g, message.author.id);
        if (oldLine) delete g.lines[oldLine];

        g.lines[String(num)] = { userId: message.author.id };
        persist();
        await refreshLinesMessage(guild, g);

        const note = oldLine ? ` (وانشالت من لاين Q${pad2(oldLine)} تلقائياً)` : '';
        await message.reply({ content: `✅ | صرتِ بلاين Q${pad2(num)}${note}.`, allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // ───── !j / !l : دخول وخروج "دوام اللاين" أثناء رايد شغال ─────
    const tokens = rawTrim.split(/\s+/);
    const cmd = (tokens[0] || '').toLowerCase();

    if (cmd === '!j' || cmd === '!l') {
        const mention = message.mentions.members?.first();
        let target = message.member;

        if (mention && mention.id !== message.author.id) {
            if (!isManager(message.member)) {
                await message.reply({ content: '❌ | تقدرين تسجلين نفسك بس، إلا كنتِ إدارة.', allowedMentions: { repliedUser: false } }).catch(() => {});
                return true;
            }
            target = mention;
        }

        if (onlineMentionModule && typeof onlineMentionModule.hasActiveSession === 'function' && !onlineMentionModule.hasActiveSession(guild.id)) {
            await message.reply({ content: '❌ | ما فيه رايد شغال الحين (استخدمي `!منشن` أول).', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        const line = findUserLine(g, target.id);
        if (!line) {
            await message.reply({ content: `❌ | ${target === message.member ? 'ما عندك' : 'ما عنده'} لاين محجوز، احجزي لاين أول بكتابة رقمه (مثل \`q4\`).`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        const dmap = getDutyMap(guild.id);

        if (cmd === '!j') {
            if (dmap.has(target.id)) {
                await message.reply({ content: `✅ | ${target === message.member ? 'أنتِ' : target} بدوام من قبل بلاين Q${pad2(line)}.`, allowedMentions: { parse: [] } }).catch(() => {});
                return true;
            }
            dmap.set(target.id, { lineNumber: line, startedAt: Date.now() });
            await message.reply({ content: `🟢 | ${target === message.member ? 'سجّلتِ دخولك' : target.toString() + ' سجّل دخوله'} بلاين Q${pad2(line)} وبدأ العد.`, allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        // cmd === '!l'
        const d = dmap.get(target.id);
        if (!d) {
            await message.reply({ content: `❌ | ${target === message.member ? 'ما سجلتِ' : 'ما سجل'} دخول بعد، اكتبي \`!j\` أول.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const elapsed = Date.now() - d.startedAt;
        dmap.delete(target.id);

        const rmap = getRoundMap(guild.id);
        rmap.set(target.id, (rmap.get(target.id) || 0) + elapsed);

        await message.reply({
            content: `🔴 | ${target === message.member ? 'طلعتِ' : target.toString() + ' طلع'} من لاين Q${pad2(line)}.\nالمدة هذي المرة: **${fmtDuration(elapsed)}**\nإجمالي هذا الدور: **${fmtDuration(rmap.get(target.id))}**`,
            allowedMentions: { parse: [] }
        }).catch(() => {});
        return true;
    }

    // ───── !raid-top [reset] : توب أصحاب اللاينات اللي صمدو، أو تصفير الدور ─────
    if (/^!raid-top\s+reset$/i.test(rawTrim)) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        roundTotals.set(guild.id, new Map());
        getDutyMap(guild.id).clear();
        await message.reply({ content: '✅ | تم تصفير إحصائيات الدوام لهذا الدور، جاهزين لرايد جديد.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    if (/^!raid-top$/i.test(rawTrim)) {
        const rmap = getRoundMap(guild.id);
        const dmap = getDutyMap(guild.id);
        const now = Date.now();

        const combined = new Map(rmap);
        for (const [uid, d] of dmap) {
            combined.set(uid, (combined.get(uid) || 0) + (now - d.startedAt));
        }

        if (combined.size === 0) {
            await message.reply({ content: '❌ | ما فيه أي بيانات دوام لهذا الدور بعد.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        const sorted = [...combined.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
        const lines = sorted.map(([uid, ms], idx) => {
            let medal = `#${idx + 1}`;
            if (idx === 0) medal = '🥇';
            else if (idx === 1) medal = '🥈';
            else if (idx === 2) medal = '🥉';
            const live = dmap.has(uid) ? ' 🟢 (بالدوام الحين)' : '';
            return `${medal} <@${uid}> — ${fmtDuration(ms)}${live}`;
        });

        const embed = new EmbedBuilder()
            .setColor(0x57F287)
            .setTitle('🏆 توب أصحاب اللاينات (هذا الدور)')
            .setDescription(lines.join('\n'));
        await message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    return false;
}

module.exports = { handleMessage };
