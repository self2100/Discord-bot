const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    StringSelectMenuBuilder
} = require('discord.js');
const fs = require('fs');
const path = require('path');

const OWNER_ID = "1567749813993345142";
const STATE_FILE = path.join(__dirname, '../bot_control.json');
const EMBED_COLOR = 0x8B0000;

function loadState() {
    try {
        if (fs.existsSync(STATE_FILE)) {
            const d = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
            if (d && typeof d.disabled === 'object' && d.disabled !== null) return d;
        }
    } catch (e) {}
    return { disabled: {} };
}

let state = loadState();

function saveState() {
    try {
        fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 4), 'utf8');
    } catch (e) {
        console.error("خطأ في حفظ حالة البوت:", e);
    }
}

function isGuildDisabled(guildId) {
    return Boolean(state.disabled[guildId]);
}

function setGuildDisabled(guildId, disabled) {
    if (disabled) state.disabled[guildId] = { since: Date.now() };
    else delete state.disabled[guildId];
    saveState();
}

function getDisabledMessage() {
    return `🚫 | تم إيقاف خدمة البوت في هذا السيرفر من قبل الأونر <@${OWNER_ID}>.\n` +
           `Bot service has been stopped in this server by the owner.`;
}

function buildPanel(client, notice = "") {
    const guilds = [...client.guilds.cache.values()].sort((a, b) =>
        (Number(isGuildDisabled(b.id)) - Number(isGuildDisabled(a.id))) || a.name.localeCompare(b.name)
    );
    const stoppedCount = guilds.filter(g => isGuildDisabled(g.id)).length;
    const head = notice ? `${notice}\n\n` : "";

    const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("🛠️ | لوحة تحكم البوت | Bot Control");

    if (guilds.length === 0) {
        embed.setDescription(`${head}ما فيه سيرفرات.`);
        return { embeds: [embed], components: [] };
    }

    embed.setDescription(
        `${head}السيرفرات: \`${guilds.length}\` | المتوقفة: \`${stoppedCount}\`\n\n` +
        `اختر السيرفر من القائمة تحت\nChoose a server below`
    );
    if (guilds.length > 25) embed.setFooter({ text: "عرض أول 25 سيرفر فقط (المتوقفة أولاً)" });

    const menu = new StringSelectMenuBuilder()
        .setCustomId("bc_select")
        .setPlaceholder("اختر السيرفر | Choose a server")
        .addOptions(guilds.slice(0, 25).map(g => ({
            label: g.name.slice(0, 100),
            description: `${isGuildDisabled(g.id) ? "🔴 متوقف | Stopped" : "🟢 شغّال | Running"} • ${g.memberCount} عضو`,
            value: g.id
        })));

    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] };
}

function buildGuildView(client, guildId, notice = "") {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return buildPanel(client, "❌ | السيرفر ما عاد موجود.");

    const disabled = isGuildDisabled(guildId);
    const head = notice ? `${notice}\n\n` : "";

    const embed = new EmbedBuilder()
        .setColor(disabled ? 0xFF0000 : 0x00C853)
        .setTitle(`🛠️ | ${guild.name}`)
        .setDescription(
            `${head}**الحالة | Status:** ${disabled ? "🔴 متوقف | Stopped" : "🟢 شغّال | Running"}\n` +
            `**ID:** \`${guild.id}\`\n` +
            `**الأعضاء | Members:** \`${guild.memberCount}\`\n\n` +
            (disabled
                ? "تريد ترجّع خدمة البوت لهذا السيرفر؟\nاضغط **تفعيل**."
                : "تريد توقف خدمة البوت بهذا السيرفر؟\nاضغط **إيقاف**.")
        );

    const toggleBtn = disabled
        ? new ButtonBuilder().setCustomId(`bc_toggle:${guildId}`).setLabel("تفعيل | Enable").setEmoji("✅").setStyle(ButtonStyle.Success)
        : new ButtonBuilder().setCustomId(`bc_toggle:${guildId}`).setLabel("إيقاف | Disable").setEmoji("⛔").setStyle(ButtonStyle.Danger);

    const backBtn = new ButtonBuilder().setCustomId("bc_back").setLabel("رجوع | Back").setEmoji("⬅️").setStyle(ButtonStyle.Secondary);

    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(toggleBtn, backBtn)] };
}

// شاشة التأكيد: هل أنت متأكد؟ نعم / لا — بدون كتابة اسم السيرفر
function buildConfirmView(client, guildId) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return buildPanel(client, "❌ | السيرفر ما عاد موجود.");

    const disabled = isGuildDisabled(guildId);
    const willDisable = !disabled; // الفعل اللي راح يصير لو ضغط "نعم"

    const embed = new EmbedBuilder()
        .setColor(willDisable ? 0xFF0000 : 0x00C853)
        .setTitle(`⚠️ | تأكيد | Confirm`)
        .setDescription(
            `**${guild.name}**\n\n` +
            (willDisable
                ? "متأكد إنك تبي **توقف** خدمة البوت بهذا السيرفر؟"
                : "متأكد إنك تبي **ترجّع** خدمة البوت لهذا السيرفر؟")
        );

    const yesBtn = new ButtonBuilder()
        .setCustomId(`bc_confirm:${guildId}`)
        .setLabel("نعم | Yes")
        .setEmoji("✅")
        .setStyle(willDisable ? ButtonStyle.Danger : ButtonStyle.Success);
    const noBtn = new ButtonBuilder().setCustomId(`bc_cancel:${guildId}`).setLabel("لا | No").setEmoji("❌").setStyle(ButtonStyle.Secondary);

    return { embeds: [embed], components: [new ActionRowBuilder().addComponents(yesBtn, noBtn)] };
}

module.exports = {
    OWNER_ID,
    isGuildDisabled,
    setGuildDisabled,
    getDisabledMessage,

    async handleJJCommand(message, client) {
        if (message.author.id !== OWNER_ID) return;

        if (message.guild) await message.delete().catch(() => {});

        try {
            await message.author.send(buildPanel(client));
        } catch (e) {
            await message.channel.send(buildPanel(client)).catch(() => {});
        }
    },

    async handleInteraction(interaction, client) {
        const id = interaction.customId;
        if (!id || !id.startsWith('bc_')) return;

        if (interaction.user.id !== OWNER_ID) {
            await interaction.reply({ content: "❌ | للمالك فقط!", ephemeral: true }).catch(() => {});
            return;
        }

        if (interaction.isStringSelectMenu() && id === 'bc_select') {
            await interaction.update(buildGuildView(client, interaction.values[0]));
            return;
        }

        if (interaction.isButton()) {
            if (id === 'bc_back') {
                await interaction.update(buildPanel(client));
                return;
            }

            // الخطوة الأولى: يضغط إيقاف/تفعيل -> تطلع شاشة تأكيد نعم/لا
            if (id.startsWith('bc_toggle:')) {
                const gid = id.split(':')[1];
                const guild = client.guilds.cache.get(gid);
                if (!guild) {
                    await interaction.update(buildPanel(client, "❌ | السيرفر ما عاد موجود."));
                    return;
                }
                await interaction.update(buildConfirmView(client, gid));
                return;
            }

            // ضغط "لا" -> يرجع لشاشة السيرفر بدون أي تغيير
            if (id.startsWith('bc_cancel:')) {
                const gid = id.split(':')[1];
                await interaction.update(buildGuildView(client, gid));
                return;
            }

            // ضغط "نعم" -> ينفّذ التبديل فعلياً
            if (id.startsWith('bc_confirm:')) {
                const gid = id.split(':')[1];
                const guild = client.guilds.cache.get(gid);
                if (!guild) {
                    await interaction.update(buildPanel(client, "❌ | السيرفر ما عاد موجود."));
                    return;
                }

                const nowDisabled = !isGuildDisabled(gid);
                setGuildDisabled(gid, nowDisabled);

                const notice = nowDisabled
                    ? `⛔ | تم إيقاف خدمة البوت في **${guild.name}**.`
                    : `✅ | تم إرجاع خدمة البوت إلى **${guild.name}**.`;

                await interaction.update(buildGuildView(client, gid, notice));
                return;
            }
        }
    }
};
