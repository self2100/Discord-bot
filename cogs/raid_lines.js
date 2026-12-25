const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const fs = require('fs');
const path = require('path');

const OWNER_ID = "1567749813993345142";
const DATA_FILE = path.join(__dirname, '../raid_lines_data.json');
const DEFAULT_MAX_LINES = 50;
const RESERVE_COOLDOWN_MS = 10 * 1000; // 10s between self-reservations

// ───────────────────────── storage ─────────────────────────

let store = {};
try {
    if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
} catch (e) {
    console.error('Error reading raid_lines data:', e.message);
}

function persist() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 4), 'utf8');
    } catch (e) {
        console.error('Error saving raid_lines data:', e.message);
    }
}

function getGuild(gid) {
    if (!store[gid]) store[gid] = { clanName: 'Clan', maxLines: DEFAULT_MAX_LINES, lines: {}, channelId: null, messageId: null, isOpen: false };
    if (!store[gid].lines) store[gid].lines = {};
    if (!store[gid].maxLines) store[gid].maxLines = DEFAULT_MAX_LINES;
    if (typeof store[gid].isOpen !== 'boolean') store[gid].isOpen = false;
    return store[gid];
}

// ───────────────────────── permissions ─────────────────────────

function isManager(member) {
    if (!member) return false;
    if (member.id === OWNER_ID) return true;
    return member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

const reserveCooldowns = new Map(); // userId -> last self-reserve timestamp

// ───────────────────────── line helpers ─────────────────────────

function findUserLine(g, userId) {
    for (const [num, val] of Object.entries(g.lines)) {
        if (val && val.userId === userId) return num;
    }
    return null;
}

function pad2(n) {
    return String(n).padStart(2, '0');
}

function buildLinesEmbed(guild) {
    const g = getGuild(guild.id);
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

async function refreshLinesMessage(guild) {
    const g = getGuild(guild.id);
    if (!g.channelId || !g.messageId) return;
    try {
        const channel = guild.channels.cache.get(g.channelId) || await guild.channels.fetch(g.channelId).catch(() => null);
        if (!channel) return;
        const msg = await channel.messages.fetch(g.messageId).catch(() => null);
        if (!msg) return;
        await msg.edit({ embeds: [buildLinesEmbed(guild)] }).catch(() => {});
    } catch (e) {}
}

// ───────────────────────── core actions ─────────────────────────

// requesterMember reserves lineNumber for themselves
function reserveLine(guild, requesterMember, lineNumber) {
    const g = getGuild(guild.id);
    if (lineNumber < 1 || lineNumber > g.maxLines) return { ok: false, error: 'bad-number' };

    const last = reserveCooldowns.get(requesterMember.id) || 0;
    const now = Date.now();
    if (requesterMember.id !== OWNER_ID && now - last < RESERVE_COOLDOWN_MS) {
        return { ok: false, error: 'cooldown', left: Math.ceil((RESERVE_COOLDOWN_MS - (now - last)) / 1000) };
    }

    const occupant = g.lines[String(lineNumber)];
    if (occupant && occupant.userId && occupant.userId !== requesterMember.id) return { ok: false, error: 'taken' };
    if (occupant && occupant.name) return { ok: false, error: 'taken-name', name: occupant.name };
    if (occupant && occupant.userId === requesterMember.id) return { ok: false, error: 'same-line' };

    reserveCooldowns.set(requesterMember.id, now);
    const oldLine = findUserLine(g, requesterMember.id);
    if (oldLine) delete g.lines[oldLine];
    g.lines[String(lineNumber)] = { userId: requesterMember.id };
    persist();
    return { ok: true, oldLine };
}

// requesterMember sets targetMember's line. Self = same rules as reserveLine. Someone else = manager only.
function setLineForUser(guild, requesterMember, lineNumber, targetMember) {
    const g = getGuild(guild.id);
    if (lineNumber < 1 || lineNumber > g.maxLines) return { ok: false, error: 'bad-number' };

    if (targetMember.id === requesterMember.id) {
        return reserveLine(guild, requesterMember, lineNumber);
    }

    if (!isManager(requesterMember)) return { ok: false, error: 'no-permission' };

    const oldLine = findUserLine(g, targetMember.id);
    if (oldLine) delete g.lines[oldLine];
    g.lines[String(lineNumber)] = { userId: targetMember.id };
    persist();
    return { ok: true, oldLine };
}

// requesterMember sets a plain-text name on a line (no real Discord user). Manager only.
function setLineName(guild, requesterMember, lineNumber, name) {
    if (!isManager(requesterMember)) return { ok: false, error: 'no-permission' };
    const g = getGuild(guild.id);
    if (lineNumber < 1 || lineNumber > g.maxLines) return { ok: false, error: 'bad-number' };

    g.lines[String(lineNumber)] = { name: String(name).trim().slice(0, 100) };
    persist();
    return { ok: true };
}

// requesterMember removes targetMember from whatever line they hold. Self = free. Someone else = manager only.
function removeLine(guild, requesterMember, targetMember) {
    if (targetMember.id !== requesterMember.id && !isManager(requesterMember)) return { ok: false, error: 'no-permission' };

    const g = getGuild(guild.id);
    const line = findUserLine(g, targetMember.id);
    if (!line) return { ok: false, error: 'no-line' };

    delete g.lines[line];
    persist();
    return { ok: true, line };
}

function setClanName(guild, requesterMember, name) {
    if (!isManager(requesterMember)) return { ok: false, error: 'no-permission' };
    const g = getGuild(guild.id);
    g.clanName = String(name).trim().slice(0, 50);
    persist();
    return { ok: true };
}

function resetLines(guild, requesterMember) {
    if (!isManager(requesterMember)) return { ok: false, error: 'no-permission' };
    const g = getGuild(guild.id);
    g.lines = {};
    persist();
    return { ok: true };
}

async function sendLinesMessage(guild, channel, requesterMember) {
    if (!isManager(requesterMember)) return { ok: false, error: 'no-permission' };
    const msg = await channel.send({ embeds: [buildLinesEmbed(guild)] }).catch(() => null);
    if (!msg) return { ok: false, error: 'send-failed' };
    const g = getGuild(guild.id);
    g.channelId = channel.id;
    g.messageId = msg.id;
    persist();
    return { ok: true };
}

// q-commands auto-clean themselves: both the user's message and the bot's reply
// vanish after 3 seconds, so the chat doesn't fill up with line-reservation spam.
const Q_AUTO_DELETE_MS = 3000;
async function qReply(message, options) {
    const sent = await message.reply(options).catch(() => null);
    setTimeout(() => {
        if (sent) sent.delete().catch(() => {});
        message.delete().catch(() => {});
    }, Q_AUTO_DELETE_MS);
    return sent;
}

// ───────────────────────── text command handler ─────────────────────────

async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    const guild = message.guild;
    const rawTrim = message.content.trim();
    const lower = rawTrim.toLowerCase();

    // ───── !lines / !sl : open the lines + send/refresh the embed (staff only) ─────
    if (/^!(?:lines|sl)$/i.test(lower)) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        getGuild(guild.id).isOpen = true;
        persist();
        const r = await sendLinesMessage(guild, message.channel, message.member);
        if (!r.ok) await message.reply({ content: '❌ | Could not send the lines message.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // ───── !el : close the lines (staff only) ─────
    if (/^!el$/i.test(lower)) {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        getGuild(guild.id).isOpen = false;
        persist();
        await message.reply({ content: '✅ | Lines are now closed — nobody can reserve a line until `!lines` or `!sl` is used again.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // ───── !linesclan Name : rename the clan shown in the title (staff only) ─────
    let m = rawTrim.match(/^!linesclan\s+(.+)$/i);
    if (m) {
        const r = setClanName(guild, message.member, m[1]);
        if (!r.ok) { await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {}); return true; }
        await refreshLinesMessage(guild);
        await message.reply({ content: `✅ | Clan name set to: **${getGuild(guild.id).clanName}**`, allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // ───── !linesreset : clear all lines (staff only) ─────
    if (/^!linesreset$/i.test(lower)) {
        const r = resetLines(guild, message.member);
        if (!r.ok) { await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {}); return true; }
        await refreshLinesMessage(guild);
        await message.reply({ content: '✅ | All lines cleared.', allowedMentions: { repliedUser: false } }).catch(() => {});
        return true;
    }

    // ───── lines closed: block all q-commands until !lines / !sl reopens them ─────
    const isQCommand = /^!?q(\s|\d|$)/i.test(rawTrim);
    if (isQCommand && !getGuild(guild.id).isOpen) {
        await qReply(message, { content: '❌ | No lines are open right now.', allowedMentions: { repliedUser: false } });
        return true;
    }

    // ───── !q @member : remove a member from whatever line they hold ─────
    m = rawTrim.match(/^!?q\s+<@!?(\d+)>$/i);
    if (m) {
        const targetId = m[1];
        const target = await guild.members.fetch(targetId).catch(() => null);
        if (!target) { await qReply(message, { content: '❌ | Member not found.', allowedMentions: { repliedUser: false } }); return true; }

        const r = removeLine(guild, message.member, target);
        if (!r.ok) {
            const msg = r.error === 'no-permission' ? '❌ | You can only remove yourself, unless you\'re staff.' : '❌ | That member doesn\'t hold a line.';
            await qReply(message, { content: msg, allowedMentions: { repliedUser: false } });
            return true;
        }
        await refreshLinesMessage(guild);
        await qReply(message, { content: `✅ | Removed <@${targetId}> from line Q${pad2(r.line)}.`, allowedMentions: { parse: [] } });
        return true;
    }

    // ───── !qN @member : set a specific member's line (self = free, others = staff) ─────
    m = rawTrim.match(/^!?q\s*(\d{1,3})\s+<@!?(\d+)>$/i);
    if (m) {
        const num = parseInt(m[1], 10);
        const targetId = m[2];
        const target = await guild.members.fetch(targetId).catch(() => null);
        if (!target) { await qReply(message, { content: '❌ | Member not found.', allowedMentions: { repliedUser: false } }); return true; }

        const r = setLineForUser(guild, message.member, num, target);
        if (!r.ok) {
            const msg = {
                'bad-number': `❌ | Line number must be between 1 and ${getGuild(guild.id).maxLines}.`,
                'no-permission': '❌ | You can only set your own line, unless you\'re staff.',
                'cooldown': `⏳ | Wait ${r.left}s before reserving again.`,
                'taken': `❌ | Line Q${pad2(num)} is already taken by someone else.`,
                'taken-name': `❌ | Line Q${pad2(num)} is reserved by staff as: ${r.name}.`,
                'same-line': `✅ | Already on line Q${pad2(num)}.`
            }[r.error] || '❌ | Could not set the line.';
            await qReply(message, { content: msg, allowedMentions: { repliedUser: false } });
            return true;
        }
        await refreshLinesMessage(guild);
        const note = r.oldLine ? ` (auto-removed from Q${pad2(r.oldLine)})` : '';
        await qReply(message, { content: `✅ | <@${targetId}> is now on line Q${pad2(num)}${note}.`, allowedMentions: { parse: [] } });
        return true;
    }

    // ───── !qN name : set a plain-text name on a line (staff only) ─────
    m = rawTrim.match(/^!?q\s*(\d{1,3})\s+(.+)$/i);
    if (m) {
        const num = parseInt(m[1], 10);
        const name = m[2].trim();
        const r = setLineName(guild, message.member, num, name);
        if (!r.ok) {
            const msg = r.error === 'bad-number' ? `❌ | Line number must be between 1 and ${getGuild(guild.id).maxLines}.` : '❌ | Staff only.';
            await qReply(message, { content: msg, allowedMentions: { repliedUser: false } });
            return true;
        }
        await refreshLinesMessage(guild);
        await qReply(message, { content: `✅ | Line Q${pad2(num)} set to: **${name.slice(0, 100)}**`, allowedMentions: { repliedUser: false } });
        return true;
    }

    // ───── !qN : self-reserve a line ─────
    m = rawTrim.match(/^!?q\s*(\d{1,3})$/i);
    if (m) {
        const num = parseInt(m[1], 10);
        const r = reserveLine(guild, message.member, num);
        if (!r.ok) {
            const msg = {
                'bad-number': `❌ | Line number must be between 1 and ${getGuild(guild.id).maxLines}.`,
                'cooldown': `⏳ | Wait ${r.left}s before reserving again.`,
                'taken': `❌ | Line Q${pad2(num)} is already taken.`,
                'taken-name': `❌ | Line Q${pad2(num)} is reserved by staff as: ${r.name}.`,
                'same-line': `✅ | You're already on line Q${pad2(num)}.`
            }[r.error] || '❌ | Could not reserve that line.';
            await qReply(message, { content: msg, allowedMentions: { repliedUser: false } });
            return true;
        }
        await refreshLinesMessage(guild);
        const note = r.oldLine ? ` (auto-removed from Q${pad2(r.oldLine)})` : '';
        await qReply(message, { content: `✅ | You're now on line Q${pad2(num)}${note}.`, allowedMentions: { repliedUser: false } });
        return true;
    }

    return false;
}

module.exports = {
    handleMessage,
    isManager,
    buildLinesEmbed,
    refreshLinesMessage,
    reserveLine,
    setLineForUser,
    setLineName,
    removeLine,
    setClanName,
    resetLines,
    sendLinesMessage,
    getGuild,
    pad2
};
