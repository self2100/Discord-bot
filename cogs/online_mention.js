const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');

const OWNER_ID = "1567749813993345142";
const COOLDOWN_MS = 30 * 1000;   // cooldown for !raidcall per guild
const CHUNK_SIZE = 40;           // max mentions per message
const LEAVE_REASON_WAIT_MS = 60 * 1000; // how long we wait for a leave reason before giving up

// ───────────────────────── permissions ─────────────────────────

function isManager(member) {
    if (!member) return false;
    if (member.id === OWNER_ID) return true;
    return member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

const cooldowns = new Map(); // guildId -> last !raidcall timestamp

// ───────────────────────── raid sessions (in-memory) ─────────────────────────
// guildId -> {
//   expected: Set, joined: Set,
//   durations: Map(userId -> {startedAt, totalMs}),
//   swaps: [{by, target, reason, at}],
//   leaves: [{userId, elapsed, reason, at}],
//   channelId, startedAt
// }
const sessions = new Map();

function hasActiveSession(guildId) {
    return sessions.has(guildId);
}

function mentionList(ids) {
    return ids.length ? ids.map(id => `<@${id}>`).join(' ') : '— none —';
}

function fmtDuration(ms) {
    const totalMin = Math.max(0, Math.round(ms / 60000));
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h === 0) return `${m}m`;
    return `${h}h ${m}m`;
}

// ───────────────────────── core actions (shared by text commands + control panel) ─────────────────────────

async function doRaidCall(guild, channel) {
    try {
        await guild.members.fetch({ withPresences: true });
    } catch (e) {}

    const online = guild.members.cache.filter(m =>
        !m.user.bot && m.presence && ['online', 'idle', 'dnd'].includes(m.presence.status)
    );

    if (online.size === 0) return { ok: false, reason: 'none-online' };

    const ids = [...online.keys()];
    const session = sessions.get(guild.id);
    if (session) {
        ids.forEach(id => session.expected.add(id));
    } else {
        sessions.set(guild.id, {
            expected: new Set(ids),
            joined: new Set(),
            durations: new Map(),
            swaps: [],
            leaves: [],
            channelId: channel.id,
            startedAt: Date.now()
        });
    }

    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const text = chunk.map(id => `<@${id}>`).join(' ');
        await channel.send({
            content: (i === 0 ? `📢 **RAID CALL! (${online.size} online)**\nType \`!join\` (or \`!j\`) when you're in 👇\n` : '') + text,
            allowedMentions: { users: chunk }
        }).catch(() => {});
    }
    return { ok: true, count: online.size };
}

function doJoin(guildId, userId) {
    const session = sessions.get(guildId);
    if (!session) return { ok: false, error: 'no-session' };

    session.joined.add(userId);
    let d = session.durations.get(userId);
    if (!d) { d = { startedAt: null, totalMs: 0 }; session.durations.set(userId, d); }

    if (d.startedAt !== null) return { ok: false, error: 'already-in' };

    d.startedAt = Date.now();
    return { ok: true };
}

// stops the timer and logs a leave entry (reason attached later via setLeaveReason, may stay null)
function doLeave(guildId, userId) {
    const session = sessions.get(guildId);
    if (!session) return { ok: false, error: 'no-session' };

    const d = session.durations.get(userId);
    if (!d || d.startedAt === null) return { ok: false, error: 'not-in' };

    const elapsed = Date.now() - d.startedAt;
    d.totalMs += elapsed;
    d.startedAt = null;

    const entry = { userId, elapsed, reason: null, at: Date.now() };
    session.leaves.push(entry);

    return { ok: true, elapsed, total: d.totalMs, entry };
}

function setLeaveReason(guildId, entry, reason) {
    if (!entry) return false;
    entry.reason = reason;
    return true;
}

// records a swap into the active session's list (if one exists); returns true if it was stored
function recordSwap(guildId, authorId, targetId, reason) {
    const session = sessions.get(guildId);
    if (!session) return false;
    session.swaps.push({ by: authorId, target: targetId, reason, at: Date.now() });
    return true;
}

function buildStatusEmbed(guild) {
    const session = sessions.get(guild.id);
    if (!session) return null;

    const joined = [...session.joined];
    const notJoined = [...session.expected].filter(id => !session.joined.has(id));

    const joinedLines = joined.map(id => {
        const d = session.durations.get(id);
        const live = d && d.startedAt !== null;
        const total = d ? d.totalMs + (live ? Date.now() - d.startedAt : 0) : 0;
        return `<@${id}>${total ? ` — ${fmtDuration(total)}${live ? ' 🟢' : ''}` : ''}`;
    });

    const swapLines = session.swaps.map(s => `<@${s.by}> ↔ <@${s.target}> — ${s.reason}`);

    const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('📋 Current Raid Status')
        .addFields(
            { name: `✅ Joined (${joined.length})`, value: joinedLines.length ? joinedLines.join('\n') : '— none —' },
            { name: `❌ Not joined (${notJoined.length})`, value: mentionList(notJoined) }
        );
    if (swapLines.length) embed.addFields({ name: `🔄 Swaps (${swapLines.length})`, value: swapLines.join('\n') });
    return embed;
}

function buildTopEmbed(guild) {
    const session = sessions.get(guild.id);
    if (!session || session.durations.size === 0) return null;

    const now = Date.now();
    const rows = [...session.durations.entries()].map(([id, d]) => {
        const live = d.startedAt !== null;
        const total = d.totalMs + (live ? now - d.startedAt : 0);
        return { id, total, live };
    }).filter(r => r.total > 0).sort((a, b) => b.total - a.total).slice(0, 20);

    if (rows.length === 0) return null;

    const lines = rows.map((r, idx) => {
        let medal = `#${idx + 1}`;
        if (idx === 0) medal = '🥇';
        else if (idx === 1) medal = '🥈';
        else if (idx === 2) medal = '🥉';
        return `${medal} <@${r.id}> — ${fmtDuration(r.total)}${r.live ? ' 🟢 (still in)' : ''}`;
    });

    return new EmbedBuilder().setColor(0x57F287).setTitle('🏆 Longest in the raid').setDescription(lines.join('\n'));
}

// dedicated view: everyone who did a swap, with whom, and the reason
function buildSwapsEmbed(guild) {
    const session = sessions.get(guild.id);
    if (!session || session.swaps.length === 0) return null;

    const lines = session.swaps.map((s, idx) => `**${idx + 1}.** <@${s.by}> ↔ <@${s.target}> — ${s.reason}`);
    return new EmbedBuilder().setColor(0xFAA61A).setTitle(`🔄 Swaps (${session.swaps.length})`).setDescription(lines.join('\n'));
}

// dedicated view: everyone who left, how long they were in before leaving, and their reason
function buildLeftEmbed(guild) {
    const session = sessions.get(guild.id);
    if (!session || session.leaves.length === 0) return null;

    const lines = session.leaves.map((l, idx) =>
        `**${idx + 1}.** <@${l.userId}> — in for **${fmtDuration(l.elapsed)}** — ${l.reason ? `reason: ${l.reason}` : '*no reason given*'}`
    );
    return new EmbedBuilder().setColor(0xED4245).setTitle(`🚪 Left the raid (${session.leaves.length})`).setDescription(lines.join('\n'));
}

// dedicated view: everyone who joined, total time accumulated (whether still in or already done)
function buildJoinedEmbed(guild) {
    const session = sessions.get(guild.id);
    if (!session || session.durations.size === 0) return null;

    const now = Date.now();
    const rows = [...session.durations.entries()].map(([id, d]) => {
        const live = d.startedAt !== null;
        const total = d.totalMs + (live ? now - d.startedAt : 0);
        return { id, total, live };
    });

    const lines = rows.map(r => `<@${r.id}> — **${fmtDuration(r.total)}**${r.live ? ' 🟢 still in' : ' ✅ done'}`);
    return new EmbedBuilder().setColor(0x5865F2).setTitle(`👥 Everyone who joined (${rows.length})`).setDescription(lines.join('\n'));
}

function doFinish(guild) {
    const session = sessions.get(guild.id);
    if (!session) return null;

    // auto-close anyone still clocked in
    const now = Date.now();
    for (const [userId, d] of session.durations.entries()) {
        if (d.startedAt !== null) {
            const elapsed = now - d.startedAt;
            d.totalMs += elapsed;
            d.startedAt = null;
            session.leaves.push({ userId, elapsed, reason: 'raid finished', at: now });
        }
    }

    const topEmbed = buildTopEmbed(guild);
    const joinedCount = session.joined.size;
    const swapCount = session.swaps.length;
    sessions.delete(guild.id);

    const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('🏁 Raid finished')
        .setDescription(`✅ Joined: ${joinedCount}\n🔄 Swaps: ${swapCount}`);

    return { embed, topEmbed };
}

// ───────────────────────── text command handler ─────────────────────────

const norm = t => String(t).trim().toLowerCase();

async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    const guild = message.guild;
    const cmd = norm(message.content).split(/\s+/)[0];

    // ───── !raidcall (alias !rc) : ping everyone online + start/update raid session ─────
    if (cmd === '!raidcall' || cmd === '!rc') {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const last = cooldowns.get(guild.id) || 0;
        const now = Date.now();
        if (message.author.id !== OWNER_ID && now - last < COOLDOWN_MS) {
            const left = Math.ceil((COOLDOWN_MS - (now - last)) / 1000);
            await message.reply({ content: `⏳ | Wait ${left}s before using this again.`, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        cooldowns.set(guild.id, now);

        const notice = await message.reply({ content: '🔎 | Gathering online members...', allowedMentions: { repliedUser: false } }).catch(() => null);
        const result = await doRaidCall(guild, message.channel);
        if (notice) await notice.delete().catch(() => {});
        if (!result.ok) await message.channel.send('😴 | Nobody is online right now.').catch(() => {});
        return true;
    }

    // ───── !join (alias !j) : mark attendance + start personal timer ─────
    if (cmd === '!join' || cmd === '!j') {
        const r = doJoin(guild.id, message.author.id);
        if (!r.ok && r.error === 'no-session') {
            await message.reply({ content: '❌ | No raid is active right now.', allowedMentions: { repliedUser: false } }).catch(() => {});
        } else if (!r.ok && r.error === 'already-in') {
            await message.reply({ content: '✅ | You\'re already clocked in.', allowedMentions: { repliedUser: false } }).catch(() => {});
        } else {
            await message.reply({ content: '🟢 | Joined! Timer started — good luck.', allowedMentions: { repliedUser: false } }).catch(() => {});
        }
        return true;
    }

    // ───── !leave (alias !l) : stop personal timer, then ask for a reason (optional) ─────
    if (cmd === '!leave' || cmd === '!l') {
        const inlineReason = message.content.trim().replace(/^!(?:leave|l)\b\s*/i, '').trim();
        const r = doLeave(guild.id, message.author.id);

        if (!r.ok && r.error === 'no-session') {
            await message.reply({ content: '❌ | No raid is active right now.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        if (!r.ok && r.error === 'not-in') {
            await message.reply({ content: '❌ | You haven\'t joined yet — type `!join` first.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }

        if (inlineReason) {
            setLeaveReason(guild.id, r.entry, inlineReason);
            await message.reply({
                content: `🔴 | Left. This stint: **${fmtDuration(r.elapsed)}** — total: **${fmtDuration(r.total)}**\n📝 Reason: ${inlineReason}`,
                allowedMentions: { repliedUser: false }
            }).catch(() => {});
            return true;
        }

        await message.reply({
            content: `🔴 | Left. This stint: **${fmtDuration(r.elapsed)}** — total: **${fmtDuration(r.total)}**\n📝 Why did you leave? (optional — reply within 60s, or skip it)`,
            allowedMentions: { repliedUser: false }
        }).catch(() => {});

        try {
            const collected = await message.channel.awaitMessages({
                filter: m => m.author.id === message.author.id,
                max: 1, time: LEAVE_REASON_WAIT_MS, errors: ['time']
            });
            const reason = collected.first().content.trim();
            setLeaveReason(guild.id, r.entry, reason);
            await message.channel.send(`📝 | Reason recorded: ${reason}`).catch(() => {});
        } catch (e) {
            // no answer in time — that's fine, just leave it without a reason
        }
        return true;
    }

    // ───── !raidstatus (alias !rs) ─────
    if (cmd === '!raidstatus' || cmd === '!rs') {
        const embed = buildStatusEmbed(guild);
        if (!embed) { await message.reply({ content: '❌ | No raid is active right now.', allowedMentions: { repliedUser: false } }).catch(() => {}); return true; }
        await message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // ───── !raidtop (alias !rt) ─────
    if (cmd === '!raidtop' || cmd === '!rt') {
        const embed = buildTopEmbed(guild);
        if (!embed) { await message.reply({ content: '❌ | No duration data yet for this raid.', allowedMentions: { repliedUser: false } }).catch(() => {}); return true; }
        await message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // ───── !finish (alias !f) : ends the raid, no punishments ─────
    if (cmd === '!finish' || cmd === '!f') {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const result = doFinish(guild);
        if (!result) { await message.reply({ content: '❌ | No raid is active right now.', allowedMentions: { repliedUser: false } }).catch(() => {}); return true; }
        await message.channel.send({ embeds: [result.embed], allowedMentions: { parse: [] } }).catch(() => {});
        if (result.topEmbed) await message.channel.send({ embeds: [result.topEmbed], allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    return false;
}

module.exports = {
    handleMessage,
    hasActiveSession,
    isManager,
    doRaidCall,
    doJoin,
    doLeave,
    setLeaveReason,
    recordSwap,
    buildStatusEmbed,
    buildTopEmbed,
    buildSwapsEmbed,
    buildLeftEmbed,
    buildJoinedEmbed,
    doFinish,
    fmtDuration
};
