const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '../leave_data.json');
const DEFAULT_MESSAGE = "مع السلامة {member}، ننتظر عودتك يوماً ما.";

function loadLeaveData() {
    try {
        if (!fs.existsSync(DATA_FILE)) return {};
        return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
    } catch (error) {
        console.error("خطأ في قراءة بيانات المغادرة:", error);
        return {};
    }
}

function saveLeaveData(data) {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 4), 'utf8');
    } catch (error) {
        console.error("خطأ في حفظ بيانات المغادرة:", error);
    }
}

function getGuildLeaveData(guildId) {
    const data = loadLeaveData();
    const g = data[guildId] || {};
    return {
        channel_id: g.channel_id || null,
        message: g.message || DEFAULT_MESSAGE,
        image_url: g.image_url || null
    };
}

function updateGuildLeaveData(guildId, guildData) {
    const data = loadLeaveData();
    data[guildId] = guildData;
    saveLeaveData(data);
}

// متغيرات الرسالة: {member} {username} {server} {count}
function formatMessage(text, { userId, username, guild }) {
    return String(text)
        .replace(/\{member\}/gi, `<@${userId}>`)
        .replace(/\{username\}/gi, username || 'Unknown')
        .replace(/\{server\}/gi, guild?.name || '')
        .replace(/\{count\}/gi, String(guild?.memberCount ?? ''));
}

function buildEmbed(guildData, ctx) {
    const embed = new EmbedBuilder()
        .setDescription(formatMessage(guildData.message, ctx).slice(0, 4000))
        .setColor(0xFF0000);
    if (guildData.image_url && /^https?:\/\//i.test(guildData.image_url)) {
        embed.setImage(guildData.image_url);
    }
    return embed;
}

async function safeReply(interaction, payload) {
    try {
        if (interaction.deferred || interaction.replied) return await interaction.editReply(payload);
        return await interaction.reply({ ...payload, ephemeral: true });
    } catch (e) {
        console.error("leave: فشل الرد:", e.message);
    }
}

module.exports = {
    leaveSetupCommand: new SlashCommandBuilder()
        .setName('leave_setup')
        .setDescription('تعيين روم رسائل المغادرة لهذا السيرفر')
        .addChannelOption(option =>
            option.setName('channel')
                .setDescription('روم المغادرة')
                .setRequired(true))
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    leaveMessageCommand: new SlashCommandBuilder()
        .setName('leave_message')
        .setDescription('تعديل رسالة المغادرة لهذا السيرفر')
        .addStringOption(option =>
            option.setName('message')
                .setDescription('الرسالة (متغيرات: {member} {username} {server} {count})')
                .setRequired(true))
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    leaveImageCommand: new SlashCommandBuilder()
        .setName('leave_image')
        .setDescription('تعديل صورة المغادرة لهذا السيرفر')
        .addStringOption(option =>
            option.setName('image_url')
                .setDescription('رابط الصورة أو الـ GIF')
                .setRequired(true))
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    testLeaveCommand: new SlashCommandBuilder()
        .setName('test_leave')
        .setDescription('تجربة رسالة المغادرة لنفسك')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async handleLeaveSetup(interaction) {
        try {
            const channel = interaction.options.getChannel('channel');
            if (!channel || !channel.isTextBased()) {
                return safeReply(interaction, { content: "❌ اختر روم كتابي صحيح." });
            }
            const guildData = getGuildLeaveData(interaction.guildId);
            guildData.channel_id = channel.id;
            updateGuildLeaveData(interaction.guildId, guildData);
            await safeReply(interaction, { content: `✅ تم ضبط روم المغادرة بنجاح: ${channel}` });
        } catch (e) {
            console.error("leave_setup:", e);
            await safeReply(interaction, { content: "❌ صار خطأ أثناء الحفظ." });
        }
    },

    async handleLeaveMessage(interaction) {
        try {
            const messageText = interaction.options.getString('message');
            const guildData = getGuildLeaveData(interaction.guildId);
            guildData.message = messageText;
            updateGuildLeaveData(interaction.guildId, guildData);
            await safeReply(interaction, { content: "✅ تم تحديث رسالة المغادرة بنجاح!" });
        } catch (e) {
            console.error("leave_message:", e);
            await safeReply(interaction, { content: "❌ صار خطأ أثناء الحفظ." });
        }
    },

    async handleLeaveImage(interaction) {
        try {
            const imageUrl = interaction.options.getString('image_url').trim();
            if (!/^https?:\/\//i.test(imageUrl)) {
                return safeReply(interaction, { content: "❌ الرابط لازم يبدأ بـ http أو https." });
            }
            const guildData = getGuildLeaveData(interaction.guildId);
            guildData.image_url = imageUrl;
            updateGuildLeaveData(interaction.guildId, guildData);
            await safeReply(interaction, { content: "✅ تم تحديث صورة المغادرة بنجاح!" });
        } catch (e) {
            console.error("leave_image:", e);
            await safeReply(interaction, { content: "❌ صار خطأ أثناء الحفظ." });
        }
    },

    async handleTestLeave(interaction) {
        try {
            const guildData = getGuildLeaveData(interaction.guildId);
            const embed = buildEmbed(guildData, {
                userId: interaction.user.id,
                username: interaction.user.username,
                guild: interaction.guild
            });
            const status = guildData.channel_id
                ? `الروم المحدد: <#${guildData.channel_id}>`
                : "⚠️ ما حددت روم المغادرة بعد، استخدم /leave_setup";
            await safeReply(interaction, { content: `تجربة رسالة المغادرة:\n${status}`, embeds: [embed] });
        } catch (e) {
            console.error("test_leave:", e);
            await safeReply(interaction, { content: "❌ صار خطأ أثناء التجربة." });
        }
    },

    async handleMemberRemove(member) {
        try {
            const guild = member.guild;
            if (!guild) return;
            if (member.id === guild.client.user.id) return;

            const guildData = getGuildLeaveData(guild.id);
            if (!guildData.channel_id) return;

            const channel = guild.channels.cache.get(guildData.channel_id)
                || await guild.channels.fetch(guildData.channel_id).catch(() => null);
            if (!channel || !channel.isTextBased()) {
                console.log(`⚠️ leave: روم المغادرة غير موجود بالسيرفر ${guild.name}`);
                return;
            }

            const embed = buildEmbed(guildData, {
                userId: member.id,
                username: member.user?.username || member.displayName,
                guild
            });

            await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
        } catch (e) {
            console.error("leave: فشل إرسال رسالة المغادرة:", e.message);
        }
    }
};
