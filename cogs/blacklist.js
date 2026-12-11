const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } = require('discord.js');
const fs = require('fs');
const path = require('path');

const OWNER_ID = "1567749813993345142";
const DATA_FILE = path.join(__dirname, '../blacklist_data.json');
const BLACKLIST_MESSAGE = "your blacklisted ⛔️";
const NOTIFY_COOLDOWN = 10 * 1000; // ما نرد على نفس الشخص أكثر من مرة كل 10 ثواني (يمنع السبام)

// ───────────────────────── التخزين ─────────────────────────

let ids = new Set();
try {
    if (fs.existsSync(DATA_FILE)) {
        const d = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
        ids = new Set((d.ids || []).map(String));
    }
} catch (e) {
    console.error("خطأ في قراءة ملف البلاك ليست:", e.message);
}

function save() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify({ ids: [...ids] }, null, 4), 'utf8');
    } catch (e) {
        console.error("خطأ في حفظ البلاك ليست:", e.message);
    }
}

function isBlacklisted(userId) {
    const id = String(userId);
    return id !== OWNER_ID && ids.has(id);
}

const lastNotified = new Map();
function shouldNotify(userId) {
    const now = Date.now();
    const last = lastNotified.get(userId) || 0;
    if (now - last < NOTIFY_COOLDOWN) return false;
    lastNotified.set(userId, now);
    return true;
}

// ───────────────────────── أمر !blacklist (للمالك فقط) ─────────────────────────

async function handleMessage(message) {
    if (message.author.bot) return false;

    const content = message.content.trim();
    const first = content.split(/\s+/)[0].toLowerCase();
    if (first !== '!blacklist') return false;

    // غير المالك: نتجاهل الأمر بصمت
    if (message.author.id !== OWNER_ID) return true;

    // الشخص المستهدف: منشن، أو آيدي مكتوب
    let target = message.mentions.users.filter(u => u.id !== message.client.user.id).first();
    if (!target) {
        const m = content.match(/\b(\d{17,20})\b/);
        if (m) target = await message.client.users.fetch(m[1]).catch(() => null);
    }

    if (!target) {
        await message.reply({
            content: "❌ | اكتب الأمر كذا: `!blacklist @الشخص`",
            allowedMentions: { repliedUser: false }
        }).catch(() => {});
        return true;
    }
    if (target.id === OWNER_ID) {
        await message.reply({ content: "❌ | ما تقدرين تحظرين نفسك (المالك).", allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }
    if (target.bot) {
        await message.reply({ content: "❌ | هذا بوت، ما أقدر أحظره.", allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    const already = ids.has(target.id);
    const question = already
        ? `⚠️ هل أنتِ متأكدة إنك تبين **إزالة الحظر** عن ${target} (\`${target.id}\`)؟`
        : `⚠️ هل أنتِ متأكدة إنك تبين **حظر** ${target} (\`${target.id}\`) من استخدام البوت نهائياً؟`;

    const buttons = () => new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('bl_yes').setLabel('نعم').setEmoji('✅')
            .setStyle(already ? ButtonStyle.Success : ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('bl_no').setLabel('لا').setEmoji('❌').setStyle(ButtonStyle.Secondary)
    );

    const msg = await message.reply({
        content: question,
        components: [buttons()],
        allowedMentions: { parse: [], repliedUser: false }
    }).catch(() => null);
    if (!msg) return true;

    const col = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 30000 });

    col.on('collect', async i => {
        try {
            if (i.user.id !== OWNER_ID) {
                return i.reply({ content: "❌ | هذا الزر للمالك فقط.", ephemeral: true });
            }

            if (i.customId === 'bl_yes') {
                if (already) {
                    ids.delete(target.id);
                    save();
                    await i.update({ content: `✅ تم إزالة الحظر عن ${target}. يقدر يستخدم البوت من جديد.`, components: [] });
                } else {
                    ids.add(target.id);
                    save();
                    await i.update({ content: `⛔️ تم حظر ${target} من استخدام البوت.`, components: [] });
                }
            } else {
                await i.update({ content: "تم الإلغاء. ❎", components: [] });
            }
            col.stop('done');
        } catch (e) { /* تجاهل */ }
    });

    col.on('end', async (_, reason) => {
        if (reason !== 'done') {
            await msg.edit({ content: "⌛ انتهى الوقت، تم الإلغاء.", components: [] }).catch(() => {});
        }
    });

    return true;
}

module.exports = {
    BLACKLIST_MESSAGE,
    isBlacklisted,
    shouldNotify,
    handleMessage
};
