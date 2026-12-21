const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits } = require('discord.js');

const OWNER_ID = "1567749813993345142";
const DATA_FILE = path.join(__dirname, '../online_mention_data.json');
const COOLDOWN_MS = 30 * 1000;   // تمنع تكرار الأمر كل كم ثانية (يحمي من الإزعاج)
const CHUNK_SIZE = 40;           // أقصى عدد منشنات بكل رسالة

const norm = t => String(t).trim().toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ');

const TRIGGER = norm('!منشن');            // يمنشن كل الأونلاين بالسيرفر
const ROLE_TRIGGER = norm('!منشن-رتبة');  // يعطي/يسحب صلاحية استخدام !منشن من رتبة معينة

// ───────────────────────── التخزين (الرتب المسموح لها تستخدم !منشن) ─────────────────────────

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
    if (!store[gid]) store[gid] = { allowedRoles: [] };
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

const cooldowns = new Map(); // guildId -> آخر وقت استخدام

// ───────────────────────── المعالج ─────────────────────────

async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    const content = norm(message.content);

    // !منشن-رتبة @الرتبة : يضيف/يسحب صلاحية استخدام !منشن من رتبة (للإدارة فقط)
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
            await message.reply({ content: `✅ | رتبة ${role} صارت تقدر تستخدم \`!منشن\`.`, allowedMentions: { parse: [] } }).catch(() => {});
        } else {
            g.allowedRoles.splice(idx, 1);
            persist();
            await message.reply({ content: `✅ | رتبة ${role} ما عادت تقدر تستخدم \`!منشن\`.`, allowedMentions: { parse: [] } }).catch(() => {});
        }
        return true;
    }

    if (content !== TRIGGER) return false;

    if (!canUseMention(message.member, message.guild.id)) {
        await message.reply({ content: '❌ | ما عندك صلاحية تستخدمين هذا الأمر. اطلبي من الإدارة `!منشن-رتبة @رتبتك`.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // الحماية من التكرار المزعج (المالك مستثنى)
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
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const text = chunk.map(id => `<@${id}>`).join(' ');
        await message.channel.send({
            content: (i === 0 ? `📢 **نداء! (${online.size} أونلاين)**\n` : '') + text,
            allowedMentions: { users: chunk }
        }).catch(() => {});
    }
    return true;
}

module.exports = { handleMessage };
