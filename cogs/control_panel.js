const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');

const onlineMention = require('./online_mention.js');
const raidSwap = require('./raid_swap.js');

// Only the owner + anyone with Manage Server/Administrator can click buttons on the panel.
// (The panel message itself is visible to everyone in the channel — Discord can't hide a
// normal text-command reply per-person — but clicks from anyone else are rejected privately.)
function canUsePanel(member) {
    return onlineMention.isManager(member);
}

function panelEmbed(guild) {
    return new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('🎛️ Raid Control Panel')
        .setDescription(
            `**${guild.name}**\n` +
            'Every action below is a button — no typing needed.\n' +
            '*Only staff (Manage Server) can use these buttons.*'
        )
        .addFields(
            { name: '📢 Raid Call', value: 'Ping everyone online', inline: true },
            { name: '📋 Status', value: 'Who joined / still in', inline: true },
            { name: '🏆 Top', value: 'Longest in the raid', inline: true },
            { name: '🔄 Swap', value: 'Log a swap with a reason', inline: true },
            { name: '🔄 Swaps List', value: 'Everyone who swapped + reason', inline: true },
            { name: '🚪 Left List', value: 'Who left, how long, and why', inline: true },
            { name: '👥 Joined List', value: 'Everyone who joined + time', inline: true }
        );
}

function panelRows() {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cp_raidcall').setLabel('Raid Call').setEmoji('📢').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('cp_status').setLabel('Status').setEmoji('📋').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('cp_top').setLabel('Top').setEmoji('🏆').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('cp_swap').setLabel('Swap').setEmoji('🔄').setStyle(ButtonStyle.Secondary)
    );
    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cp_swapslist').setLabel('Swaps List').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('cp_leftlist').setLabel('Left List').setEmoji('🚪').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('cp_joinedlist').setLabel('Joined List').setEmoji('👥').setStyle(ButtonStyle.Secondary)
    );
    return [row1, row2];
}

// ───────────────────────── !start ─────────────────────────

async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    if (message.content.trim().toLowerCase() !== '!start') return false;

    if (!canUsePanel(message.member)) {
        await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    await message.channel.send({ embeds: [panelEmbed(message.guild)], components: panelRows() }).catch(() => {});
    return true;
}

// ───────────────────────── buttons ─────────────────────────

async function handleButton(interaction) {
    if (!interaction.customId.startsWith('cp_')) return false;

    if (!canUsePanel(interaction.member)) {
        await interaction.reply({ content: '❌ | Staff only.', ephemeral: true }).catch(() => {});
        return true;
    }

    const guild = interaction.guild;
    const id = interaction.customId;

    try {
        if (id === 'cp_raidcall') {
            await interaction.deferReply({ ephemeral: true });
            const r = await onlineMention.doRaidCall(guild, interaction.channel);
            await interaction.editReply(r.ok ? `✅ | Pinged ${r.count} online members.` : '😴 | Nobody is online right now.');
            return true;
        }

        if (id === 'cp_status') {
            const embed = onlineMention.buildStatusEmbed(guild);
            if (!embed) { await interaction.reply({ content: '❌ | No raid is active right now.', ephemeral: true }).catch(() => {}); return true; }
            await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        if (id === 'cp_top') {
            const embed = onlineMention.buildTopEmbed(guild);
            if (!embed) { await interaction.reply({ content: '❌ | No duration data yet.', ephemeral: true }).catch(() => {}); return true; }
            await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        if (id === 'cp_swapslist') {
            const embed = onlineMention.buildSwapsEmbed(guild);
            if (!embed) { await interaction.reply({ content: '❌ | No swaps recorded yet.', ephemeral: true }).catch(() => {}); return true; }
            await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        if (id === 'cp_leftlist') {
            const embed = onlineMention.buildLeftEmbed(guild);
            if (!embed) { await interaction.reply({ content: '❌ | Nobody has left yet.', ephemeral: true }).catch(() => {}); return true; }
            await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        if (id === 'cp_joinedlist') {
            const embed = onlineMention.buildJoinedEmbed(guild);
            if (!embed) { await interaction.reply({ content: '❌ | Nobody has joined yet.', ephemeral: true }).catch(() => {}); return true; }
            await interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        if (id === 'cp_swap') {
            await interaction.reply({
                content: 'Who is this a swap with?',
                components: [new ActionRowBuilder().addComponents(
                    new UserSelectMenuBuilder().setCustomId('cp_swap_user').setPlaceholder('Choose a member').setMinValues(1).setMaxValues(1)
                )],
                ephemeral: true
            }).catch(() => {});
            return true;
        }
    } catch (e) {
        console.error('Control panel button error:', e);
        try {
            const msg = { content: '❌ | Something went wrong.', ephemeral: true };
            if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
            else await interaction.reply(msg);
        } catch (_) {}
    }
    return true;
}

// ───────────────────────── user-select menu (swap target) ─────────────────────────

async function handleSelect(interaction) {
    if (!interaction.customId.startsWith('cp_')) return false;

    if (!canUsePanel(interaction.member)) {
        await interaction.reply({ content: '❌ | Staff only.', ephemeral: true }).catch(() => {});
        return true;
    }

    if (interaction.customId === 'cp_swap_user') {
        const targetId = interaction.values[0];
        const modal = new ModalBuilder().setCustomId(`cp_swap_modal:${targetId}`).setTitle('Swap reason');
        const input = new TextInputBuilder().setCustomId('reason').setLabel('Reason for the swap').setStyle(TextInputStyle.Paragraph).setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await interaction.showModal(modal);
        return true;
    }
    return true;
}

// ───────────────────────── modal (swap reason) ─────────────────────────

async function handleModal(interaction) {
    if (!interaction.customId.startsWith('cp_swap_modal:')) return false;

    if (!canUsePanel(interaction.member)) {
        await interaction.reply({ content: '❌ | Staff only.', ephemeral: true }).catch(() => {});
        return true;
    }

    const targetId = interaction.customId.split(':')[1];
    const reason = interaction.fields.getTextInputValue('reason').trim();

    const posted = await raidSwap.announceSwap(interaction.guild, interaction.user.id, targetId, reason);
    await interaction.reply({
        content: posted
            ? '✅ | Swap recorded and announced.'
            : '✅ | Swap recorded. (No announcement channel set — use `!ch #channel`)',
        allowedMentions: { parse: [] }
    }).catch(() => {});
    return true;
}

module.exports = { handleMessage, handleButton, handleSelect, handleModal };
