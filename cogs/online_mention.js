const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');

const OWNER_ID = "1567749813993345142";
const DATA_FILE = path.join(__dirname, '../online_mention_data.json');
const COOLDOWN_MS = 30 * 1000;   // تمنع تكرار !منشن كل كم ثانية (يحمي من الإزعاج)
const CHUNK_SIZE = 40;           // أقصى عدد منشنات بكل رسالة

const MAX_WARNINGS = 5;                      // عدد فرص التحذير قبل التايم أوت
const TIMEOUT_MS = 2 * 24 * 60 * 60 * 1000;  // تايم أوت يومين

const norm = t => String(t).trim().toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ');

const TRIGGER = norm('!منشن');            // يمنشن كل الأونلاين بالسيرفر + يبدأ/يحدّث جلسة رايد
const ROLE_TRIGGER = norm('!منشن-رتبة');  // يعطي/يسحب صلاحية استخدام الأوامر من رتبة معينة
const JOIN_TRIGGER = norm('!join');       // العضو يسجل حضوره بالرايد
const JOINS_TRIGGER = norm('!raid_joins');// يعرض مين دخل ومين ما دخل لين الحين
const FINISH_TRIGGER = norm('!finish');   // ينهي الرايد ويحاسب الغياب
const EXCUSE_PREFIX = '!عذر';             // عضو يكتب عذره عن الرايد الحالي (!عذر السبب)
const EXCUSE_CH_PREFIX = '!عذر-روم';      // تحديد روم الأعذار (للإدارة فقط)
const WARN_CHECK_LOWER = norm('!warn_check'); // (بادئة) يعرض عدد تحذيرات عضو

// ───────────────────────── التخزين (الرتب المسموح لها + عداد التحذيرات) ─────────────────────────

let store = {};
try {
    if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
} catch (e) {
    console.error('خطأ في قراءة ملف المنشن:', e.message);
}

function persist() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 4), 'utf8');
    } catch (e) {
        console.error('خطأ في حفظ ملف المنشن:', e.message);
    }
}

function getGuild(gid) {
    if (!store[gid]) store[gid] = { allowedRoles: [], missedRaids: {}, excuseChannelId: null };
    if (!store[gid].missedRaids) store[gid].missedRaids = {};
    return store[gid];
}

// ───────────────────────── الصلاحيات ─────────────────────────

function isManager(member) {
    if (!member) return false;
    if (member.id === OWNER_ID) return true;
    return member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

function canUseMention(member, guildId) {
    if (isManager(member)) return true;
    const g = getGuild(guildId);
    return member.roles.cache.some(r => g.allowedRoles.includes(r.id));
}

const cooldowns = new Map(); // guildId -> آخر وقت استخدام !منشن

// ───────────────────────── جلسات الرايد (بالذاكرة) ─────────────────────────
// guildId -> { expected: Set(userId), joined: Set(userId), channelId, startedBy, startedAt }
const sessions = new Map();

function mentionList(ids) {
    return ids.length ? ids.map(id => `<@${id}>`).join(' ') : '— لا أحد —';
}

// ───────────────────────── المعالج ─────────────────────────

async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    const content = norm(message.content);

    // ───── !منشن-رتبة @الرتبة : يضيف/يسحب صلاحية استخدام الأوامر من رتبة (للإدارة فقط) ─────
    if (content.startsWith(ROLE_TRIGGER)) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const role = message.mentions.roles.first();
        if (!role) {
            await message.reply({ content: '❌ | اكتبي: `!منشن-رتبة @الرتبة`', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const g = getGuild(message.guild.id);
        const idx = g.allowedRoles.indexOf(role.id);
        if (idx === -1) {
            g.allowedRoles.push(role.id);
            persist();
            await message.reply({ content: `✅ | رتبة ${role} صارت تقدر تستخدم \`!منشن\` و\`!raid_joins\` و\`!finish\`.`, allowedMentions: { parse: [] } }).catch(() => {});
        } else {
            g.allowedRoles.splice(idx, 1);
            persist();
            await message.reply({ content: `✅ | رتبة ${role} ما عادت تقدر تستخدمهم.`, allowedMentions: { parse: [] } }).catch(() => {});
        }
        return true;
    }

    // ───── !منشن : يمنشن كل الأونلاين + يبدأ/يحدّث جلسة رايد ─────
    if (content === TRIGGER) {
        if (!canUseMention(message.member, message.guild.id)) {
            await message.reply({ content: '❌ | ما عندك صلاحية تستخدمين هذا الأمر. اطلبي من الإدارة `!منشن-رتبة @رتبتك`.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        const last = cooldowns.get(message.guild.id) || 0;
        const now = Date.now();
        if (message.author.id !== OWNER_ID && now - last < COOLDOWN_MS) {
            const left = Math.ceil((COOLDOWN_MS - (now - last)) / 1000);
            await message.reply({ content: `⏳ | انتظري ${left} ثانية قبل ما تستخدمينه مرة ثانية.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        cooldowns.set(message.guild.id, now);

        const notice = await message.reply({ content: '🔎 | جاري جمع الأعضاء الأونلاين...', allowedMentions: { repliedUser: false } }).catch(() => null);

        // نجيب الأعضاء مع حالتهم (أونلاين)، يحتاج الـ GuildPresences intent وهو مفعّل أصلاً
        try {
            await message.guild.members.fetch({ withPresences: true });
        } catch (e) {}

        const online = message.guild.members.cache.filter(m =>
            !m.user.bot && m.presence && ['online', 'idle', 'dnd'].includes(m.presence.status)
        );

        if (notice) await notice.delete().catch(() => {});

        if (online.size === 0) {
            await message.channel.send('😴 | ما فيه أحد أونلاين الحين.').catch(() => {});
            return true;
        }

        const ids = [...online.keys()];

        // تسجيل/تحديث جلسة الرايد لهذا السيرفر (ندمج الأونلاين الجداد مع أي جلسة شغالة)
        const session = sessions.get(message.guild.id);
        if (session) {
            ids.forEach(id => session.expected.add(id));
        } else {
            sessions.set(message.guild.id, {
                expected: new Set(ids),
                joined: new Set(),
                excused: new Set(),
                channelId: message.channelId,
                startedBy: message.author.id,
                startedAt: Date.now()
            });
        }

        for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
            const chunk = ids.slice(i, i + CHUNK_SIZE);
            const text = chunk.map(id => `<@${id}>`).join(' ');
            await message.channel.send({
                content: (i === 0 ? `📢 **نداء رايد! (${online.size} أونلاين)**\nاكتبوا \`!join\` لما تدخلون 👇\n` : '') + text,
                allowedMentions: { users: chunk }
            }).catch(() => {});
        }
        return true;
    }

    // ───── !join : العضو يسجل حضوره بالرايد الحالي ─────
    if (content === JOIN_TRIGGER) {
        const session = sessions.get(message.guild.id);
        if (!session) {
            await message.reply({ content: '❌ | ما فيه رايد شغال الحين.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        if (session.joined.has(message.author.id)) {
            await message.reply({ content: '✅ | أنتِ مسجّلة بالفعل بهذا الرايد.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        session.joined.add(message.author.id);
        await message.reply({ content: '✅ | تم تسجيلك بالرايد، بالتوفيق!', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // ───── !raid_joins : يعرض مين دخل ومين ما دخل لين الحين ─────
    if (content === JOINS_TRIGGER) {
        if (!canUseMention(message.member, message.guild.id)) {
            await message.reply({ content: '❌ | ما عندك صلاحية تستخدمين هذا الأمر.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const session = sessions.get(message.guild.id);
        if (!session) {
            await message.reply({ content: '❌ | ما فيه رايد شغال الحين.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const joined = [...session.joined];
        const notJoined = [...session.expected].filter(id => !session.joined.has(id));
        const embed = new EmbedBuilder()
            .setColor(0x5865F2)
            .setTitle('📋 حالة الرايد الحالي')
            .addFields(
                { name: `✅ دخلوا (${joined.length})`, value: mentionList(joined) },
                { name: `❌ ما دخلوا بعد (${notJoined.length})`, value: mentionList(notJoined) }
            );
        await message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // ───── !finish : ينهي الرايد، يحذر/يعاقب الغايبين ─────
    if (content === FINISH_TRIGGER) {
        if (!canUseMention(message.member, message.guild.id)) {
            await message.reply({ content: '❌ | ما عندك صلاحية تستخدمين هذا الأمر.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const session = sessions.get(message.guild.id);
        if (!session) {
            await message.reply({ content: '❌ | ما فيه رايد شغال الحين عشان تنهينه.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        const missed = [...session.expected].filter(id => !session.joined.has(id) && !session.excused.has(id));
        const g = getGuild(message.guild.id);
        const lines = [];

        for (const userId of missed) {
            const member = await message.guild.members.fetch(userId).catch(() => null);
            if (!member || member.user.bot || isManager(member)) continue; // الإدارة والمالك مستثنون

            const count = (g.missedRaids[userId] || 0) + 1;
            if (count >= MAX_WARNINGS) {
                g.missedRaids[userId] = 0;
                const ok = await member.timeout(TIMEOUT_MS, 'غياب متكرر عن الرايدات (5 تحذيرات)').catch(() => false);
                lines.push(`⏰ <@${userId}> — وصل ${MAX_WARNINGS} تحذيرات → تايم أوت يومين${ok ? '' : ' (⚠️ ما قدرت أعطيه تايم أوت، تأكدي من صلاحيات البوت)'}`);
            } else {
                g.missedRaids[userId] = count;
                lines.push(`⚠️ <@${userId}> — تحذير ${count}/${MAX_WARNINGS}`);
            }
        }
        persist();
        sessions.delete(message.guild.id);

        const embed = new EmbedBuilder()
            .setColor(0xED4245)
            .setTitle('🏁 انتهى الرايد')
            .setDescription(
                `✅ دخلوا: ${session.joined.size}\n` +
                `📝 معتذرون: ${session.excused.size}\n` +
                `❌ ما دخلوا (بدون عذر): ${missed.length}` +
                (lines.length ? `\n\n${lines.join('\n')}` : '\n\n🎉 كل الأونلاين دخلوا الرايد أو اعتذروا!')
            );
        await message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // ───── !عذر-روم #الروم : تحديد الروم اللي توصل له أعذار الأعضاء (للإدارة فقط) ─────
    const rawTrim = message.content.trim();
    const rawLower = rawTrim.toLowerCase();

    if (rawLower.startsWith(EXCUSE_CH_PREFIX)) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const channel = message.mentions.channels.first();
        if (!channel) {
            await message.reply({ content: '❌ | اكتبي: `!عذر-روم #الروم`', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const g = getGuild(message.guild.id);
        g.excuseChannelId = channel.id;
        persist();
        await message.reply({ content: `✅ | أعذار الأعضاء بتوصل من الحين لروم ${channel}.\nتأكدي إن صلاحيات هذا الروم محصورة على من عندهم Manage Server بس.`, allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // ───── !عذر السبب : عضو يعتذر عن الرايد الحالي ─────
    if (rawLower.startsWith(EXCUSE_PREFIX) && !rawLower.startsWith(EXCUSE_CH_PREFIX)) {
        const session = sessions.get(message.guild.id);
        if (!session) {
            await message.reply({ content: '❌ | ما فيه رايد شغال الحين، ما تحتاجين تكتبين عذر.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        if (session.joined.has(message.author.id)) {
            await message.reply({ content: '✅ | أنتِ مسجّلة إنك دخلتِ الرايد أصلاً، ما تحتاجين عذر.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const reason = rawTrim.slice(EXCUSE_PREFIX.length).trim();
        if (!reason) {
            await message.reply({ content: '❌ | اكتبي السبب: `!عذر السبب هنا`', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        session.excused.add(message.author.id);
        await message.reply({ content: '✅ | تم تسجيل عذرك، ما راح تاخذين تحذير بهذا الرايد.', allowedMentions: { repliedUser: false } }).catch(() => {});

        const g = getGuild(message.guild.id);
        if (g.excuseChannelId) {
            const ch = message.guild.channels.cache.get(g.excuseChannelId);
            if (ch) {
                const embed = new EmbedBuilder()
                    .setColor(0xFAA61A)
                    .setTitle('📝 عذر عن الرايد')
                    .setDescription(`**العضو:** ${message.author}\n**السبب:** ${reason}`)
                    .setTimestamp();
                await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
            }
        } else {
            await message.channel.send({
                content: '⚠️ | ما فيه روم محدد لأعذار الرايد. خبري الإدارة يحطونه بأمر `!عذر-روم #الروم`.',
                allowedMentions: { parse: [] }
            }).catch(() => {});
        }
        return true;
    }

    // ───── !warn_check @عضو : يعرض تحذيرات الرايد المتبقية على عضو (للإدارة فقط) ─────
    if (rawLower.startsWith(WARN_CHECK_LOWER)) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const target = message.mentions.members?.first();
        if (!target) {
            await message.reply({ content: '❌ | اكتبي: `!warn_check @العضو`', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const g = getGuild(message.guild.id);
        const count = g.missedRaids[target.id] || 0;
        const left = Math.max(0, MAX_WARNINGS - count);
        await message.channel.send({
            content: `📋 ${target} عنده **${count}/${MAX_WARNINGS}** تحذيرات غياب عن الرايدات.\nباقي له **${left}** قبل ما ياخذ تايم أوت يومين.`,
            allowedMentions: { parse: [] }
        }).catch(() => {});
        return true;
    }

    return false;
}

// يستخدمه ملف raid_lines.js عشان يعرف إذا فيه رايد شغال الحين
function hasActiveSession(guildId) {
    return sessions.has(guildId);
}

module.exports = { handleMessage, hasActiveSession };
