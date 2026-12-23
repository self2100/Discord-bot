const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits, EmbedBuilder } = require('discord.js');

const OWNER_ID = "1567749813993345142";
const DATA_FILE = path.join(__dirname, '../online_mention_data.json');
const COOLDOWN_MS = 30 * 1000;   // cooldown for !raidcall per guild
const CHUNK_SIZE = 40;           // max mentions per message

const MAX_WARNINGS = 5;                      // warnings before timeout
const TIMEOUT_MS = 2 * 24 * 60 * 60 * 1000;  // 2-day timeout

// ───────────────────────── storage (allowed roles + warning counts) ─────────────────────────

let store = {};
try {
    if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
} catch (e) {
    console.error('Error reading online_mention data:', e.message);
}

function persist() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 4), 'utf8');
    } catch (e) {
        console.error('Error saving online_mention data:', e.message);
    }
}

function getGuild(gid) {
    if (!store[gid]) store[gid] = { allowedRoles: [], missedRaids: {}, excuseChannelId: null };
    if (!store[gid].missedRaids) store[gid].missedRaids = {};
    return store[gid];
}

// ───────────────────────── permissions ─────────────────────────

function isManager(member) {
    if (!member) return false;
    if (member.id === OWNER_ID) return true;
    return member.permissions.has(PermissionFlagsBits.Administrator) || member.permissions.has(PermissionFlagsBits.ManageGuild);
}

function canUseRaidTools(member, guildId) {
    if (isManager(member)) return true;
    const g = getGuild(guildId);
    return member.roles.cache.some(r => g.allowedRoles.includes(r.id));
}

const cooldowns = new Map(); // guildId -> last !raidcall timestamp

// ───────────────────────── raid sessions (in-memory) ─────────────────────────
// guildId -> { expected: Set, joined: Set, excused: Set, durations: Map(userId -> {startedAt, totalMs}), channelId, startedBy, startedAt }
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
            excused: new Set(),
            durations: new Map(),
            channelId: channel.id,
            startedBy: null,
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

function doLeave(guildId, userId) {
    const session = sessions.get(guildId);
    if (!session) return { ok: false, error: 'no-session' };

    const d = session.durations.get(userId);
    if (!d || d.startedAt === null) return { ok: false, error: 'not-in' };

    const elapsed = Date.now() - d.startedAt;
    d.totalMs += elapsed;
    d.startedAt = null;
    return { ok: true, elapsed, total: d.totalMs };
}

function buildStatusEmbed(guild) {
    const session = sessions.get(guild.id);
    if (!session) return null;

    const joined = [...session.joined];
    const notJoined = [...session.expected].filter(id => !session.joined.has(id) && !session.excused.has(id));
    const excused = [...session.excused];

    const joinedLines = joined.map(id => {
        const d = session.durations.get(id);
        const live = d && d.startedAt !== null;
        const total = d ? d.totalMs + (live ? Date.now() - d.startedAt : 0) : 0;
        return `<@${id}>${total ? ` — ${fmtDuration(total)}${live ? ' 🟢' : ''}` : ''}`;
    });

    return new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('📋 Current Raid Status')
        .addFields(
            { name: `✅ Joined (${joined.length})`, value: joinedLines.length ? joinedLines.join('\n') : '— none —' },
            { name: `📝 Excused (${excused.length})`, value: mentionList(excused) },
            { name: `❌ Not joined (${notJoined.length})`, value: mentionList(notJoined) }
        );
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

async function doFinish(guild) {
    const session = sessions.get(guild.id);
    if (!session) return null;

    // auto-close anyone still clocked in
    const now = Date.now();
    for (const d of session.durations.values()) {
        if (d.startedAt !== null) { d.totalMs += now - d.startedAt; d.startedAt = null; }
    }

    const topEmbed = buildTopEmbed(guild);
    const missed = [...session.expected].filter(id => !session.joined.has(id) && !session.excused.has(id));
    const g = getGuild(guild.id);
    const lines = [];

    for (const userId of missed) {
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member || member.user.bot || isManager(member)) continue;

        const count = (g.missedRaids[userId] || 0) + 1;
        if (count >= MAX_WARNINGS) {
            g.missedRaids[userId] = 0;
            const ok = await member.timeout(TIMEOUT_MS, 'Repeatedly missed raids (5 warnings)').catch(() => false);
            lines.push(`⏰ <@${userId}> — reached ${MAX_WARNINGS} warnings → 2-day timeout${ok ? '' : ' (⚠️ could not timeout, check bot permissions)'}`);
        } else {
            g.missedRaids[userId] = count;
            lines.push(`⚠️ <@${userId}> — warning ${count}/${MAX_WARNINGS}`);
        }
    }
    persist();
    sessions.delete(guild.id);

    const embed = new EmbedBuilder()
        .setColor(0xED4245)
        .setTitle('🏁 Raid finished')
        .setDescription(
            `✅ Joined: ${session.joined.size}\n` +
            `📝 Excused: ${session.excused.size}\n` +
            `❌ Missed (no excuse): ${missed.length}` +
            (lines.length ? `\n\n${lines.join('\n')}` : '\n\n🎉 Everyone online joined or was excused!')
        );

    return { embed, topEmbed };
}

function doExcuse(guildId, userId, reason) {
    const session = sessions.get(guildId);
    if (!session) return { ok: false, error: 'no-session' };
    if (session.joined.has(userId)) return { ok: false, error: 'already-joined' };
    if (!reason) return { ok: false, error: 'no-reason' };

    session.excused.add(userId);
    return { ok: true };
}

function checkWarn(guildId, userId) {
    const g = getGuild(guildId);
    const count = g.missedRaids[userId] || 0;
    return { count, left: Math.max(0, MAX_WARNINGS - count) };
}

// ───────────────────────── text command handler ─────────────────────────

const norm = t => String(t).trim().toLowerCase();

async function handleMessage(message) {
    if (message.author.bot || !message.guild) return false;
    const guild = message.guild;
    const content = norm(message.content);
    const tokens = content.split(/\s+/);
    const cmd = tokens[0];

    // ───── !raidrole @role (alias !rr) : toggle which role may use raid tools ─────
    if (cmd === '!raidrole' || cmd === '!rr') {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const role = message.mentions.roles.first();
        if (!role) {
            await message.reply({ content: '❌ | Usage: `!raidrole @role`', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const g = getGuild(guild.id);
        const idx = g.allowedRoles.indexOf(role.id);
        if (idx === -1) { g.allowedRoles.push(role.id); persist(); await message.reply({ content: `✅ | ${role} can now use \`!raidcall\`, \`!raidstatus\` and \`!finish\`.`, allowedMentions: { parse: [] } }).catch(() => {}); }
        else { g.allowedRoles.splice(idx, 1); persist(); await message.reply({ content: `✅ | ${role} can no longer use them.`, allowedMentions: { parse: [] } }).catch(() => {}); }
        return true;
    }

    // ───── !raidcall (alias !rc) : ping everyone online + start/update raid session ─────
    if (cmd === '!raidcall' || cmd === '!rc') {
        if (!canUseRaidTools(message.member, guild.id)) {
            await message.reply({ content: '❌ | You don\'t have permission. Ask staff for `!raidrole @yourrole`.', allowedMentions: { repliedUser: false } }).catch(() => {});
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

    // ───── !leave (alias !l) : stop personal timer ─────
    if (cmd === '!leave' || cmd === '!l') {
        const r = doLeave(guild.id, message.author.id);
        if (!r.ok && r.error === 'no-session') {
            await message.reply({ content: '❌ | No raid is active right now.', allowedMentions: { repliedUser: false } }).catch(() => {});
        } else if (!r.ok && r.error === 'not-in') {
            await message.reply({ content: '❌ | You haven\'t joined yet — type `!join` first.', allowedMentions: { repliedUser: false } }).catch(() => {});
        } else {
            await message.reply({ content: `🔴 | Left. This stint: **${fmtDuration(r.elapsed)}** — total this raid: **${fmtDuration(r.total)}**`, allowedMentions: { repliedUser: false } }).catch(() => {});
        }
        return true;
    }

    // ───── !raidstatus (alias !rs) ─────
    if (cmd === '!raidstatus' || cmd === '!rs') {
        if (!canUseRaidTools(message.member, guild.id)) {
            await message.reply({ content: '❌ | You don\'t have permission.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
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

    // ───── !finish (alias !f) ─────
    if (cmd === '!finish' || cmd === '!f') {
        if (!canUseRaidTools(message.member, guild.id)) {
            await message.reply({ content: '❌ | You don\'t have permission.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const result = await doFinish(guild);
        if (!result) { await message.reply({ content: '❌ | No raid is active right now.', allowedMentions: { repliedUser: false } }).catch(() => {}); return true; }
        await message.channel.send({ embeds: [result.embed], allowedMentions: { parse: [] } }).catch(() => {});
        if (result.topEmbed) await message.channel.send({ embeds: [result.topEmbed], allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // ───── !excuse <reason> (alias !ex) ─────
    if (cmd === '!excuse' || cmd === '!ex') {
        const reason = message.content.trim().split(/\s+/).slice(1).join(' ').trim();
        const r = doExcuse(guild.id, message.author.id, reason);
        if (!r.ok) {
            const msg = {
                'no-session': '❌ | No raid is active right now — no need for an excuse.',
                'already-joined': '✅ | You\'re already marked as joined, no excuse needed.',
                'no-reason': '❌ | Usage: `!excuse your reason here`'
            }[r.error] || '❌ | Could not register your excuse.';
            await message.reply({ content: msg, allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        await message.reply({ content: '✅ | Excuse recorded, you won\'t get a warning for this raid.', allowedMentions: { repliedUser: false } }).catch(() => {});

        const g = getGuild(guild.id);
        if (g.excuseChannelId) {
            const ch = guild.channels.cache.get(g.excuseChannelId);
            if (ch) {
                const embed = new EmbedBuilder().setColor(0xFAA61A).setTitle('📝 Raid excuse').setDescription(`**Member:** ${message.author}\n**Reason:** ${reason}`).setTimestamp();
                await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
            }
        } else {
            await message.channel.send({ content: '⚠️ | No excuse channel set yet. Staff can set one with `!excusechannel #channel`.', allowedMentions: { parse: [] } }).catch(() => {});
        }
        return true;
    }

    // ───── !excusechannel #channel (alias !ec) ─────
    if (cmd === '!excusechannel' || cmd === '!ec') {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const channel = message.mentions.channels.first();
        if (!channel) {
            await message.reply({ content: '❌ | Usage: `!excusechannel #channel`', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const g = getGuild(guild.id);
        g.excuseChannelId = channel.id;
        persist();
        await message.reply({ content: `✅ | Excuses will now go to ${channel}. Make sure its permissions are limited to staff.`, allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    // ───── !warncheck @member (alias !wc) ─────
    if (cmd === '!warncheck' || cmd === '!wc') {
        if (!isManager(message.member)) {
            await message.reply({ content: '❌ | Staff only.', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const target = message.mentions.members?.first();
        if (!target) {
            await message.reply({ content: '❌ | Usage: `!warncheck @member`', allowedMentions: { repliedUser: false } }).catch(() => {});
            return true;
        }
        const r = checkWarn(guild.id, target.id);
        await message.channel.send({ content: `📋 ${target} has **${r.count}/${MAX_WARNINGS}** raid-absence warnings.\n**${r.left}** left before a 2-day timeout.`, allowedMentions: { parse: [] } }).catch(() => {});
        return true;
    }

    return false;
}

module.exports = {
    handleMessage,
    hasActiveSession,
    isManager,
    canUseRaidTools,
    doRaidCall,
    doJoin,
    doLeave,
    doExcuse,
    checkWarn,
    buildStatusEmbed,
    buildTopEmbed,
    doFinish,
    fmtDuration
};
