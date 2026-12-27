const { PermissionFlagsBits } = require('discord.js');
const fs = require('fs');
const path = require('path');

const OWNER_ID = "1567749813993345142";
const DATA_FILE = path.join(__dirname, '../taanif_data.json');

let store = {};
try {
    if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
} catch (e) {
    console.error('خطأ في قراءة ملف التعنيف:', e.message);
}

function persist() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 4), 'utf8');
    } catch (e) {
        console.error('خطأ في حفظ ملف التعنيف:', e.message);
    }
}

function getGuild(gid) {
    if (!store[gid]) store[gid] = { muted: [] };
    return store[gid];
}

function isManager(member) {
    if (!member) return false;
    if (member.id === OWNER_ID) return true;
    return member.permissions.has(PermissionFlagsBits.Administrator)
        || member.permissions.has(PermissionFlagsBits.ManageMessages)
        || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

function isMuted(guildId, userId) {
    const g = store[guildId];
    return !!(g && g.muted.includes(userId));
}

// يشتغل على كل رسالة بالسيرفر (مو بس الأوامر) - يحذفها فوراً لو كاتبها معنّف
// لازم يُستدعى أول شي بـ messageCreate، قبل أي معالجة ثانية
async function handleAutoDelete(message) {
    if (!message.guild) return false;
    if (!isMuted(message.guild.id, message.author.id)) return false;
    await message.delete().catch(() => {});
    return true;
}

// !تعنيف @عضو : يفعّل/يلغي التعنيف (يعمل بكل رومات السيرفر مرة وحدة)
async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    const rawTrim = message.content.trim();
    if (!rawTrim.startsWith('!تعنيف')) return false;

    if (!isManager(message.member)) {
        await message.reply({ content: '❌ | هذا الأمر للإدارة فقط.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    const target = message.mentions.members?.first();
    if (!target) {
        await message.reply({ content: '❌ | اكتبي: `!تعنيف @العضو`', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }
    if (target.id === OWNER_ID) {
        await message.reply({ content: '❌ | ما تقدرين تعنّفين المالك.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    const g = getGuild(message.guild.id);
    const idx = g.muted.indexOf(target.id);

    if (idx === -1) {
        g.muted.push(target.id);
        persist();
        await message.reply({
            content: `🔇 | تم تفعيل التعنيف على ${target} — كل رسائله بأي روم بتنحذف تلقائياً حتى يُرفع عنه.`,
            allowedMentions: { parse: [] }
        }).catch(() => {});
    } else {
        g.muted.splice(idx, 1);
        persist();
        await message.reply({ content: `✅ | تم رفع التعنيف عن ${target}.`, allowedMentions: { parse: [] } }).catch(() => {});
    }
    return true;
}

module.exports = { handleMessage, handleAutoDelete, isMuted };
