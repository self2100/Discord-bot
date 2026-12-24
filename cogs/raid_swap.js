const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const fs = require('fs');
const path = require('path');

const onlineMention = require('./online_mention.js');

const OWNER_ID = "1567749813993345142";
const DATA_FILE = path.join(__dirname, '../raid_swap_data.json');
const REASON_WAIT_MS = 60 * 1000; // how long we wait for the reason if it wasn't typed inline

let store = {};
try {
    if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
} catch (e) {
    console.error('Error reading raid_swap data:', e.message);
}

function persist() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 4), 'utf8');
    } catch (e) {
        console.error('Error saving raid_swap data:', e.message);
    }
}

function getGuild(gid) {
    if (!store[gid]) store[gid] = { channelId: null };
    return store[gid];
}

function isManager(member) {
    if (!member) return false;
    if (member.id === OWNER_ID) return true;
    return member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

// Logs the swap into the active raid session (if any) and announces it to the configured channel.
// Returns true if an announcement was actually posted.
async function announceSwap(guild, authorId, targetId, reason) {
    onlineMention.recordSwap(guild.id, authorId, targetId, reason);

    const g = getGuild(guild.id);
    if (!g.channelId) return false;
    const ch = guild.channels.cache.get(g.channelId);
    if (!ch) return false;

    const embed = new EmbedBuilder()
        .setColor(0xFAA61A)
        .setTitle('🔄 Raid Swap')
        .setDescription(`**From:** <@${authorId}>\n**With:** <@${targetId}>\n**Reason:** ${reason}`)
        .setTimestamp();
    await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
    return true;
}

// ───────────────────────── text command handler ─────────────────────────

async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    const guild = message.guild;
    const rawTrim = message.content.trim();

    // ───── !ch #channel : set where swap announcements go (staff only) ─────
    const chMatch = rawTrim.match(/^!ch\s+<#(\d+)>$/i);
    if (chMatch) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const g = getGuild(guild.id);
        g.channelId = chMatch[1];
        persist();
        await message.reply({ content: `✅ | Swap announcements will go to <#${chMatch[1]}>.`, allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // ───── !swap @member [reason] : log a swap (reason inline, or the bot asks for it) ─────
    const swapMatch = rawTrim.match(/^!swap\s+<@!?(\d+)>\s*(.*)$/i);
    if (swapMatch) {
        const targetId = swapMatch[1];
        let reason = swapMatch[2].trim();

        if (!reason) {
            await message.reply({ content: '📝 | What\'s the reason for the swap? (reply within 60s)', allowedMentions: { repliedUser: false } }).catch(() => {});
            try {
                const collected = await message.channel.awaitMessages({
                    filter: m => m.author.id === message.author.id,
                    max: 1, time: REASON_WAIT_MS, errors: ['time']
                });
                reason = collected.first().content.trim();
            } catch (e) {
                await message.channel.send('⌛ | Timed out, swap not recorded.').catch(() => {});
                return true;
            }
        }

        const posted = await announceSwap(guild, message.author.id, targetId, reason);
        await message.reply({
            content: posted
                ? '✅ | Swap recorded and announced.'
                : '✅ | Swap recorded. (No announcement channel set — use `!ch #channel`)',
            allowedMentions: { parse: [] }
        }).catch(() => {});
        return true;
    }

    return false;
}

module.exports = { handleMessage, announceSwap, isManager };
