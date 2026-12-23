const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    UserSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle,
    ComponentType
} = require('discord.js');

const onlineMention = require('./online_mention.js');
const raidLines = require('./raid_lines.js');

const OWNER_ID = "1567749813993345142";

// Only the owner + anyone with Manage Server/Administrator can click buttons on the panel.
// (The panel message itself is visible to everyone in the channel — Discord can't hide a
// normal text-command reply per-person — but clicks from anyone else are rejected privately.)
function canUsePanel(member) {
    return onlineMention.isManager(member); // owner / Administrator / Manage Guild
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
            { name: '📢 Raid', value: 'Call • Status • Top • Finish', inline: true },
            { name: '🙋 Self', value: 'Join • Leave', inline: true },
            { name: '🔥 Lines', value: 'Set • Remove • Send • Reset', inline: true },
            { name: '👤 On behalf of a member', value: 'Mark Joined • Mark Left', inline: true }
        );
}

function panelRows() {
    const row1 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cp_raidcall').setLabel('Raid Call').setEmoji('📢').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('cp_join').setLabel('Join').setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('cp_leave').setLabel('Leave').setEmoji('🚪').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('cp_status').setLabel('Status').setEmoji('📋').setStyle(ButtonStyle.Primary)
    );
    const row2 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cp_finish').setLabel('Finish').setEmoji('🏁').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('cp_top').setLabel('Top').setEmoji('🏆').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('cp_sendlines').setLabel('Send Lines').setEmoji('📜').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('cp_resetlines').setLabel('Reset Lines').setEmoji('🧹').setStyle(ButtonStyle.Secondary)
    );
    const row3 = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cp_setpos').setLabel('Set Position').setEmoji('📝').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('cp_removepos').setLabel('Remove Position').setEmoji('❌').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('cp_markjoin').setLabel('Mark Joined').setEmoji('📥').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('cp_markleave').setLabel('Mark Left').setEmoji('📤').setStyle(ButtonStyle.Secondary)
    );
    return [row1, row2, row3];
}

function userSelectRow(customId, placeholder) {
    return new ActionRowBuilder().addComponents(
        new UserSelectMenuBuilder().setCustomId(customId).setPlaceholder(placeholder).setMinValues(1).setMaxValues(1)
    );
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

        if (id === 'cp_join') {
            const r = onlineMention.doJoin(guild.id, interaction.user.id);
            const text = !r.ok
                ? (r.error === 'no-session' ? '❌ | No raid is active right now.' : '✅ | Already clocked in.')
                : '🟢 | Joined! Timer started.';
            await interaction.reply({ content: text, ephemeral: true }).catch(() => {});
            return true;
        }

        if (id === 'cp_leave') {
            const r = onlineMention.doLeave(guild.id, interaction.user.id);
            const text = !r.ok
                ? (r.error === 'no-session' ? '❌ | No raid is active right now.' : '❌ | You haven\'t joined yet.')
                : `🔴 | Left. This stint: **${onlineMention.fmtDuration(r.elapsed)}** — total: **${onlineMention.fmtDuration(r.total)}**`;
            await interaction.reply({ content: text, ephemeral: true }).catch(() => {});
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

        if (id === 'cp_finish') {
            const result = await onlineMention.doFinish(guild);
            if (!result) { await interaction.reply({ content: '❌ | No raid is active right now.', ephemeral: true }).catch(() => {}); return true; }
            await interaction.reply({ embeds: [result.embed], allowedMentions: { parse: [] } }).catch(() => {});
            if (result.topEmbed) await interaction.followUp({ embeds: [result.topEmbed], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        if (id === 'cp_sendlines') {
            const r = await raidLines.sendLinesMessage(guild, interaction.channel, interaction.member);
            await interaction.reply({ content: r.ok ? '✅ | Lines message sent.' : '❌ | Could not send it.', ephemeral: true }).catch(() => {});
            return true;
        }

        if (id === 'cp_resetlines') {
            const r = raidLines.resetLines(guild, interaction.member);
            await raidLines.refreshLinesMessage(guild);
            await interaction.reply({ content: r.ok ? '✅ | All lines cleared.' : '❌ | Could not reset.', ephemeral: true }).catch(() => {});
            return true;
        }

        // these need to pick a member first
        if (id === 'cp_setpos') {
            await interaction.reply({ content: 'Select the member to place:', components: [userSelectRow('cp_setpos_user', 'Choose a member')], ephemeral: true }).catch(() => {});
            return true;
        }
        if (id === 'cp_removepos') {
            await interaction.reply({ content: 'Select the member to remove:', components: [userSelectRow('cp_removepos_user', 'Choose a member')], ephemeral: true }).catch(() => {});
            return true;
        }
        if (id === 'cp_markjoin') {
            await interaction.reply({ content: 'Select the member to mark as joined:', components: [userSelectRow('cp_markjoin_user', 'Choose a member')], ephemeral: true }).catch(() => {});
            return true;
        }
        if (id === 'cp_markleave') {
            await interaction.reply({ content: 'Select the member to mark as left:', components: [userSelectRow('cp_markleave_user', 'Choose a member')], ephemeral: true }).catch(() => {});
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

// ───────────────────────── user-select menus ─────────────────────────

async function handleSelect(interaction) {
    if (!interaction.customId.startsWith('cp_')) return false;

    if (!canUsePanel(interaction.member)) {
        await interaction.reply({ content: '❌ | Staff only.', ephemeral: true }).catch(() => {});
        return true;
    }

    const guild = interaction.guild;
    const id = interaction.customId;
    const targetId = interaction.values[0];
    const target = await guild.members.fetch(targetId).catch(() => null);
    if (!target) { await interaction.update({ content: '❌ | Member not found.', components: [] }).catch(() => {}); return true; }

    try {
        if (id === 'cp_setpos_user') {
            const modal = new ModalBuilder().setCustomId(`cp_setpos_modal:${target.id}`).setTitle(`Set line for ${target.user.username}`);
            const input = new TextInputBuilder().setCustomId('line').setLabel('Line number').setStyle(TextInputStyle.Short).setRequired(true).setPlaceholder('e.g. 4');
            modal.addComponents(new ActionRowBuilder().addComponents(input));
            await interaction.showModal(modal);
            return true;
        }

        if (id === 'cp_removepos_user') {
            const r = raidLines.removeLine(guild, interaction.member, target);
            await raidLines.refreshLinesMessage(guild);
            const text = r.ok ? `✅ | Removed ${target} from line Q${raidLines.pad2(r.line)}.` : '❌ | That member doesn\'t hold a line.';
            await interaction.update({ content: text, components: [], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        if (id === 'cp_markjoin_user') {
            const r = onlineMention.doJoin(guild.id, target.id);
            const text = !r.ok
                ? (r.error === 'no-session' ? '❌ | No raid is active right now.' : `✅ | ${target} is already clocked in.`)
                : `🟢 | Marked ${target} as joined.`;
            await interaction.update({ content: text, components: [], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }

        if (id === 'cp_markleave_user') {
            const r = onlineMention.doLeave(guild.id, target.id);
            const text = !r.ok
                ? (r.error === 'no-session' ? '❌ | No raid is active right now.' : `❌ | ${target} hasn't joined yet.`)
                : `🔴 | Marked ${target} as left. Stint: **${onlineMention.fmtDuration(r.elapsed)}** — total: **${onlineMention.fmtDuration(r.total)}**`;
            await interaction.update({ content: text, components: [], allowedMentions: { parse: [] } }).catch(() => {});
            return true;
        }
    } catch (e) {
        console.error('Control panel select error:', e);
        try { await interaction.update({ content: '❌ | Something went wrong.', components: [] }); } catch (_) {}
    }
    return true;
}

// ───────────────────────── modal (set position: needs a line number) ─────────────────────────

async function handleModal(interaction) {
    if (!interaction.customId.startsWith('cp_setpos_modal:')) return false;

    if (!canUsePanel(interaction.member)) {
        await interaction.reply({ content: '❌ | Staff only.', ephemeral: true }).catch(() => {});
        return true;
    }

    const targetId = interaction.customId.split(':')[1];
    const guild = interaction.guild;
    const target = await guild.members.fetch(targetId).catch(() => null);
    if (!target) { await interaction.reply({ content: '❌ | Member not found.', ephemeral: true }).catch(() => {}); return true; }

    const raw = interaction.fields.getTextInputValue('line').trim();
    const num = parseInt(raw, 10);
    if (!Number.isInteger(num)) {
        await interaction.reply({ content: '❌ | That\'s not a valid line number.', ephemeral: true }).catch(() => {});
        return true;
    }

    const r = raidLines.setLineForUser(guild, interaction.member, num, target);
    await raidLines.refreshLinesMessage(guild);

    const text = {
        'bad-number': '❌ | Invalid line number.',
        'no-permission': '❌ | You can only set your own line.',
        'cooldown': '⏳ | Wait a moment before reserving again.',
        'taken': `❌ | Line Q${raidLines.pad2(num)} is already taken.`,
        'taken-name': `❌ | Line Q${raidLines.pad2(num)} is reserved as: ${r.name}.`,
        'same-line': `✅ | Already on line Q${raidLines.pad2(num)}.`
    }[r.error] || (r.ok ? `✅ | ${target} is now on line Q${raidLines.pad2(num)}${r.oldLine ? ` (auto-removed from Q${raidLines.pad2(r.oldLine)})` : ''}.` : '❌ | Could not set the line.');

    await interaction.reply({ content: text, allowedMentions: { parse: [] } }).catch(() => {});
    return true;
}

module.exports = { handleMessage, handleButton, handleSelect, handleModal };
