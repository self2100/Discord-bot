const {
    EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    StringSelectMenuBuilder, ChannelSelectMenuBuilder, ChannelType,
    ComponentType, PermissionFlagsBits, AuditLogEvent
} = require('discord.js');
const fs = require('fs');
const path = require('path');

const OWNER_ID = "1567749813993345142";
const normTrig = t => String(t).trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ');
const TRIGGER = normTrig("!حماية");       // يقبل !حماية و !حمايه
const TRIGGER_LOGS = normTrig("!sec_logs");
const DATA_FILE = path.join(__dirname, '../antinuke_data.json');
const WINDOW_MS = 10 * 60 * 1000; // 10 دقايق

// حد كل حماية (عدد الأفعال خلال 10 دقايق قبل ما يتعاقب)
const LIMITS = {
    mass_bans: 5,
    mass_kicks: 5,
    channel_creates: 8,
    channel_deletes: 3,
    role_creates: 8,
    role_deletes: 3
};

// الحمايات اللي تسأل عنها رسالة !حماية، بالترتيب
const PROTECTIONS = [
    ['mass_bans', '🔨 Mass bans', 'Stop mass bans in a short time window.\nإيقاف الباندات الجماعية بوقت قصير (ويفك الحظر عنهم).'],
    ['mass_kicks', '👢 Mass kicks', 'Stop mass kicks in a short time window.\nإيقاف الطردات الجماعية بوقت قصير.'],
    ['channel_creates', '📁 Channel creates', 'Stop mass channel creation used to hide raids.\nإيقاف إنشاء الرومات الجماعي (ويحذف اللي انسوّى).'],
    ['channel_deletes', '🗑️ Channel deletes', 'Stop mass channel deletion during nuke attempts.\nإيقاف حذف الرومات الجماعي (ويرجّع الرومات بنفس الاسم).'],
    ['role_creates', '🎭 Role creates', 'Stop mass role creation.\nإيقاف إنشاء الرتب الجماعي (ويحذف اللي انسوّى).'],
    ['role_deletes', '🗑️ Role deletes', 'Stop mass role deletion.\nإيقاف حذف الرتب الجماعي (ويرجّع الرتب بنفس الاسم والصلاحيات).'],
    ['bot_adds', '🤖 Bot adds', "Kicks a bot added by a member who isn't exempt, and punishes that member.\nيطرد أي بوت ينضاف من عضو غير مستثنى ويعاقب اللي أضافه."],
    ['member_prunes', '🧹 Member prunes', 'Punishes whoever runs a member prune.\nيعاقب اللي يسوي تقليم أعضاء (Prune).'],
    ['staff_roles_given', '🛡️ Giving staff roles', 'Fires when a member is given a role with Administrator, Kick Members, Ban Members, Manage Channels, Manage Roles, Manage Server, Manage Webhooks, Manage Messages, Manage Threads or Manage Nicknames. Takes the role back off the member and punishes whoever gave it.'],
    ['staff_role_edits', '⚙️ Staff role edits', 'Fires on any permission edit to a role that has Administrator, Kick Members, Ban Members, Manage Channels, Manage Roles, Manage Server, Manage Webhooks, Manage Messages, Manage Threads or Manage Nicknames. Reverts the change and punishes whoever edited it.']
];

const DANGEROUS_PERMS = [
    PermissionFlagsBits.Administrator, PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers,
    PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageGuild,
    PermissionFlagsBits.ManageWebhooks, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ManageThreads,
    PermissionFlagsBits.ManageNicknames
];
const isDangerousRole = role => !role.managed && DANGEROUS_PERMS.some(p => role.permissions.has(p));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const guard = fn => async (...args) => { try { await fn(...args); } catch (e) { console.error('خطأ بنظام الحماية (Anti-Nuke):', e); } };

// ───────────────────────── التخزين ─────────────────────────

let store = {};
try {
    if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) || {};
} catch (e) {
    console.error('خطأ في قراءة ملف الحماية:', e.message);
}

function persist() {
    try {
        fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 4), 'utf8');
    } catch (e) {
        console.error('خطأ في حفظ ملف الحماية:', e.message);
    }
}

function isEnabled(guildId, type) {
    const g = store[guildId];
    return !!(g && g.enabled && g.protections && g.protections[type]);
}

// ───────────────────────── تتبع العدّادات (لكل تنفيذ) ─────────────────────────

const windows = new Map(); // `${guildId}:${type}:${executorId}` -> [{ts, data}]

function track(guildId, type, executorId, data) {
    const key = `${guildId}:${type}:${executorId}`;
    const now = Date.now();
    const arr = (windows.get(key) || []).filter(e => now - e.ts < WINDOW_MS);
    arr.push({ ts: now, data });
    windows.set(key, arr);
    return arr;
}
function clearTrack(guildId, type, executorId) {
    windows.delete(`${guildId}:${type}:${executorId}`);
}

// ───────────────────────── أدوات مشتركة ─────────────────────────

let BOT_ID = null;

function isExempt(guild, userId) {
    if (!userId) return true; // ما عرفنا منو، نتجاهل تفادياً لعقوبة خاطئة
    if (userId === OWNER_ID) return true;
    if (userId === guild.ownerId) return true;
    if (BOT_ID && userId === BOT_ID) return true;
    return false;
}

// يبحث بسجل التدقيق عن منفّذ عملية معينة
async function findExecutor(guild, type, targetId, { wait = 1200, filter = null } = {}) {
    try {
        if (wait) await sleep(wait);
        const logs = await guild.fetchAuditLogs({ type, limit: 10 });
        const now = Date.now();
        const entry = logs.entries.find(e =>
            now - e.createdTimestamp < 15000 &&
            (!targetId || e.targetId === targetId || e.target?.id === targetId) &&
            (!filter || filter(e))
        );
        return entry ? entry.executor : null;
    } catch (e) {
        return null;
    }
}

// يسحب كل رتب العضو اللي يقدر البوت يسحبها (أقل من أعلى رتبة للبوت)
async function stripRoles(guild, userId, reason) {
    try {
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return;
        const me = guild.members.me;
        if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) return;
        const top = me.roles.highest.position;
        const toRemove = member.roles.cache.filter(r => r.id !== guild.id && !r.managed && r.position < top);
        if (toRemove.size === 0) return;
        await member.roles.remove(toRemove, reason).catch(() => {});
    } catch (e) {}
}

// ───────────────────────── اللوقات ─────────────────────────

const TYPE_LABEL = {
    mass_bans: 'باند', mass_kicks: 'طرد', channel_creates: 'إنشاء روم',
    channel_deletes: 'حذف روم', role_creates: 'إنشاء رتبة', role_deletes: 'حذف رتبة'
};

// روم اللوقات اللي حددتيه بـ !sec_logs (لو البوت يقدر يكتب فيه)
function getLogChannel(guild) {
    const id = store[guild.id]?.logChannelId;
    if (!id) return null;
    const ch = guild.channels.cache.get(id);
    const me = guild.members.me;
    if (!ch || !me) return null;
    const perms = ch.permissionsFor(me);
    if (!perms || !perms.has(PermissionFlagsBits.ViewChannel) || !perms.has(PermissionFlagsBits.SendMessages) || !perms.has(PermissionFlagsBits.EmbedLinks)) return null;
    return ch;
}

// fallback = true: لو ما فيه روم لوقات، يرسل بروم السيستم أو أول روم يقدر يكتب فيه
async function sendToLogs(guild, embed, { fallback = false } = {}) {
    try {
        let ch = getLogChannel(guild);
        if (!ch && fallback) {
            const me = guild.members.me;
            ch = guild.systemChannel;
            if (!ch || !ch.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)) {
                ch = guild.channels.cache.find(c => c.isTextBased?.() && !c.isThread?.() && c.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages));
            }
        }
        if (!ch) return;
        await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
    } catch (e) {}
}

// تنبيه عقوبة / إرجاع (يروح لروم اللوقات، أو الاحتياطي إذا ما انحدد)
async function notify(guild, text) {
    const embed = new EmbedBuilder().setColor(0xED4245).setTitle('🛡️ نظام الحماية (Anti-Nuke)').setDescription(text).setTimestamp();
    await sendToLogs(guild, embed, { fallback: true });
}

// تحذير لكل فعل قبل ما يوصل الحد (لروم اللوقات فقط)
async function warnLog(guild, executor, type, count) {
    const limit = LIMITS[type];
    if (!limit || count >= limit) return;
    const embed = new EmbedBuilder()
        .setColor(0xFAA61A)
        .setTitle('⚠️ تنبيه: نشاط مشبوه')
        .setDescription(`<@${executor.id}> (\`${executor.username}\`) سوّى **${TYPE_LABEL[type]}**\nالعدّاد: **${count}/${limit}** خلال 10 دقايق`)
        .setTimestamp();
    await sendToLogs(guild, embed);
}

// ───────────────────────── الأحداث (الحماية الفعلية) ─────────────────────────

function register(client) {
    BOT_ID = client.user.id;

    // 🔨 باند جماعي
    client.on('guildBanAdd', guard(async ban => {
        const guild = ban.guild;
        if (!isEnabled(guild.id, 'mass_bans')) return;
        const executor = await findExecutor(guild, AuditLogEvent.MemberBanAdd, ban.user.id);
        if (!executor || isExempt(guild, executor.id)) return;

        const arr = track(guild.id, 'mass_bans', executor.id, { userId: ban.user.id });
        await warnLog(guild, executor, 'mass_bans', arr.length);
        if (arr.length >= LIMITS.mass_bans) {
            await stripRoles(guild, executor.id, 'Anti-Nuke: باند جماعي');
            for (const e of arr) await guild.bans.remove(e.data.userId).catch(() => {});
            clearTrack(guild.id, 'mass_bans', executor.id);
            await notify(guild, `تم اكتشاف **باند جماعي** من <@${executor.id}>.\n✅ تمت إزالة رتبه وفك الحظر عن الأعضاء.`);
        }
    }));

    // 👢 طرد جماعي (نفرّق بينه وبين الباند)
    client.on('guildMemberRemove', guard(async member => {
        const guild = member.guild;
        if (!isEnabled(guild.id, 'mass_kicks')) return;

        const wasBanned = await findExecutor(guild, AuditLogEvent.MemberBanAdd, member.id, { wait: 500 });
        if (wasBanned) return; // هذا حظر، يتكفل فيه mass_bans

        const executor = await findExecutor(guild, AuditLogEvent.MemberKick, member.id);
        if (!executor || isExempt(guild, executor.id)) return;

        const arr = track(guild.id, 'mass_kicks', executor.id, {});
        await warnLog(guild, executor, 'mass_kicks', arr.length);
        if (arr.length >= LIMITS.mass_kicks) {
            await stripRoles(guild, executor.id, 'Anti-Nuke: طرد جماعي');
            clearTrack(guild.id, 'mass_kicks', executor.id);
            await notify(guild, `تم اكتشاف **طرد جماعي** من <@${executor.id}>.\n✅ تمت إزالة رتبه. (ما نقدر نرجّع المطرودين تلقائياً)`);
        }
    }));

    // 📁 إنشاء رومات جماعي
    client.on('channelCreate', guard(async channel => {
        const guild = channel.guild;
        if (!guild || !isEnabled(guild.id, 'channel_creates')) return;
        const executor = await findExecutor(guild, AuditLogEvent.ChannelCreate, channel.id);
        if (!executor || isExempt(guild, executor.id)) return;

        const arr = track(guild.id, 'channel_creates', executor.id, { id: channel.id });
        await warnLog(guild, executor, 'channel_creates', arr.length);
        if (arr.length >= LIMITS.channel_creates) {
            await stripRoles(guild, executor.id, 'Anti-Nuke: إنشاء رومات جماعي');
            for (const e of arr) {
                const ch = guild.channels.cache.get(e.data.id);
                if (ch) await ch.delete('Anti-Nuke: إنشاء رومات جماعي').catch(() => {});
            }
            clearTrack(guild.id, 'channel_creates', executor.id);
            await notify(guild, `تم اكتشاف **إنشاء رومات جماعي** من <@${executor.id}>.\n✅ تمت إزالة رتبه وحذف الرومات اللي أنشأها.`);
        }
    }));

    // 🗑️ حذف رومات جماعي (ويرجعها)
    client.on('channelDelete', guard(async channel => {
        const guild = channel.guild;
        if (!guild || !isEnabled(guild.id, 'channel_deletes')) return;
        const executor = await findExecutor(guild, AuditLogEvent.ChannelDelete, channel.id);
        if (!executor || isExempt(guild, executor.id)) return;

        const arr = track(guild.id, 'channel_deletes', executor.id, {
            name: channel.name, type: channel.type, parentId: channel.parentId || undefined,
            topic: channel.topic || undefined, nsfw: channel.nsfw, rateLimitPerUser: channel.rateLimitPerUser
        });
        await warnLog(guild, executor, 'channel_deletes', arr.length);
        if (arr.length >= LIMITS.channel_deletes) {
            await stripRoles(guild, executor.id, 'Anti-Nuke: حذف رومات جماعي');
            for (const e of arr) {
                await guild.channels.create({
                    name: e.data.name, type: e.data.type, parent: e.data.parentId,
                    topic: e.data.topic, nsfw: e.data.nsfw, rateLimitPerUser: e.data.rateLimitPerUser || 0
                }).catch(() => {});
            }
            clearTrack(guild.id, 'channel_deletes', executor.id);
            await notify(guild, `تم اكتشاف **حذف رومات جماعي** من <@${executor.id}>.\n✅ تمت إزالة رتبه وإرجاع الرومات بنفس الاسم.`);
        }
    }));

    // 🎭 إنشاء رتب جماعي
    client.on('roleCreate', guard(async role => {
        const guild = role.guild;
        if (!isEnabled(guild.id, 'role_creates')) return;
        const executor = await findExecutor(guild, AuditLogEvent.RoleCreate, role.id);
        if (!executor || isExempt(guild, executor.id)) return;

        const arr = track(guild.id, 'role_creates', executor.id, { id: role.id });
        await warnLog(guild, executor, 'role_creates', arr.length);
        if (arr.length >= LIMITS.role_creates) {
            await stripRoles(guild, executor.id, 'Anti-Nuke: إنشاء رتب جماعي');
            for (const e of arr) {
                const r = guild.roles.cache.get(e.data.id);
                if (r) await r.delete('Anti-Nuke: إنشاء رتب جماعي').catch(() => {});
            }
            clearTrack(guild.id, 'role_creates', executor.id);
            await notify(guild, `تم اكتشاف **إنشاء رتب جماعي** من <@${executor.id}>.\n✅ تمت إزالة رتبه وحذف الرتب اللي أنشأها.`);
        }
    }));

    // 🗑️ حذف رتب جماعي (ويرجعها)
    client.on('roleDelete', guard(async role => {
        const guild = role.guild;
        if (!isEnabled(guild.id, 'role_deletes')) return;
        const executor = await findExecutor(guild, AuditLogEvent.RoleDelete, role.id);
        if (!executor || isExempt(guild, executor.id)) return;

        const arr = track(guild.id, 'role_deletes', executor.id, {
            name: role.name, color: role.color, hoist: role.hoist,
            mentionable: role.mentionable, permissions: role.permissions.bitfield.toString()
        });
        await warnLog(guild, executor, 'role_deletes', arr.length);
        if (arr.length >= LIMITS.role_deletes) {
            await stripRoles(guild, executor.id, 'Anti-Nuke: حذف رتب جماعي');
            for (const e of arr) {
                await guild.roles.create({
                    name: e.data.name, color: e.data.color, hoist: e.data.hoist,
                    mentionable: e.data.mentionable, permissions: BigInt(e.data.permissions)
                }).catch(() => {});
            }
            clearTrack(guild.id, 'role_deletes', executor.id);
            await notify(guild, `تم اكتشاف **حذف رتب جماعي** من <@${executor.id}>.\n✅ تمت إزالة رتبه وإرجاع الرتب بنفس الاسم والصلاحيات.`);
        }
    }));

    // 🤖 إضافة بوت (فوري)
    client.on('guildMemberAdd', guard(async member => {
        const guild = member.guild;
        if (!member.user.bot || !isEnabled(guild.id, 'bot_adds')) return;
        const executor = await findExecutor(guild, AuditLogEvent.BotAdd, member.id);
        if (!executor || isExempt(guild, executor.id)) return;

        await member.kick('Anti-Nuke: إضافة بوت غير موثوق').catch(() => {});
        await stripRoles(guild, executor.id, 'Anti-Nuke: إضافة بوت غير موثوق');
        await notify(guild, `تم اكتشاف إضافة بوت (**${member.user.tag}**) بواسطة <@${executor.id}>.\n✅ تم طرد البوت وإزالة رتب من أضافه.`);
    }));

    // 🧹 تقليم أعضاء جماعي (Prune) - فوري، عن طريق سجل التدقيق مباشرة
    client.on('guildAuditLogEntryCreate', guard(async (entry, guild) => {
        if (entry.action !== AuditLogEvent.MemberPrune) return;
        if (!isEnabled(guild.id, 'member_prunes')) return;
        const executorId = entry.executorId || entry.executor?.id;
        if (!executorId || isExempt(guild, executorId)) return;

        await stripRoles(guild, executorId, 'Anti-Nuke: تقليم أعضاء جماعي');
        await notify(guild, `تم اكتشاف **Member Prune** من <@${executorId}>.\n✅ تمت إزالة رتبه. (ما نقدر نرجّع المطرودين تلقائياً)`);
    }));

    // 🛡️ إعطاء رتبة إدارية خطيرة لعضو (فوري)
    client.on('guildMemberUpdate', guard(async (oldMember, newMember) => {
        const guild = newMember.guild;
        if (newMember.user.bot || !isEnabled(guild.id, 'staff_roles_given')) return;

        const oldRoles = new Set(oldMember.roles.cache.keys());
        const addedIds = [...newMember.roles.cache.keys()].filter(id => !oldRoles.has(id));
        if (addedIds.length === 0) return;

        const dangerous = addedIds.map(id => newMember.roles.cache.get(id)).filter(r => r && isDangerousRole(r));
        if (dangerous.length === 0) return;

        const executor = await findExecutor(guild, AuditLogEvent.MemberRoleUpdate, newMember.id);
        if (!executor || isExempt(guild, executor.id)) return;

        await newMember.roles.remove(dangerous, 'Anti-Nuke: إعطاء رتبة إدارية خطيرة').catch(() => {});
        await stripRoles(guild, executor.id, 'Anti-Nuke: إعطاء رتبة إدارية خطيرة');
        await notify(guild, `<@${executor.id}> أعطى ${newMember} رتبة إدارية خطيرة (${dangerous.map(r => r.name).join('، ')}).\n✅ تم سحب الرتبة وإزالة رتب من أعطاها.`);
    }));

    // ⚙️ تعديل صلاحيات رتبة إدارية (فوري، ويرجع الصلاحيات)
    client.on('roleUpdate', guard(async (oldRole, newRole) => {
        const guild = newRole.guild;
        if (newRole.managed || !isEnabled(guild.id, 'staff_role_edits')) return;
        if (oldRole.permissions.bitfield === newRole.permissions.bitfield) return;
        if (!isDangerousRole(oldRole) && !isDangerousRole(newRole)) return;

        const executor = await findExecutor(guild, AuditLogEvent.RoleUpdate, newRole.id, {
            filter: e => e.changes?.some(c => c.key === 'permissions')
        });
        if (!executor || isExempt(guild, executor.id)) return;

        await newRole.setPermissions(oldRole.permissions, 'Anti-Nuke: تعديل صلاحيات رتبة إدارية').catch(() => {});
        await stripRoles(guild, executor.id, 'Anti-Nuke: تعديل صلاحيات رتبة إدارية');
        await notify(guild, `<@${executor.id}> عدّل صلاحيات رتبة ${newRole}.\n✅ تم إرجاع الصلاحيات وإزالة رتب من عدّلها.`);
    }));
}

// ───────────────────────── الإعداد: !حماية (للمالك فقط) ─────────────────────────

async function stepByStep(channel, guild, existing) {
    const defaults = existing?.protections || {};
    const answers = {};
    let msg = null;

    for (let i = 0; i < PROTECTIONS.length; i++) {
        const [key, title, desc] = PROTECTIONS[i];
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('anu_yes').setLabel('نعم').setStyle(ButtonStyle.Success).setEmoji('✅'),
            new ButtonBuilder().setCustomId('anu_no').setLabel('لا').setStyle(ButtonStyle.Secondary).setEmoji('❌')
        );
        const limitInfo = LIMITS[key]
            ? `\n\n**LIMIT PER 10 MINUTES:** ${LIMITS[key]}\n**PUNISHMENT:** Remove all roles`
            : `\n\n**PUNISHMENT:** Remove all roles`;
        const current = existing ? `\n\nالحالة الحالية: ${defaults[key] ? '✅ مفعّلة' : '❌ غير مفعّلة'}` : '';
        const embed = new EmbedBuilder()
            .setColor(0x5865F2)
            .setTitle(`🛡️ الحماية ${i + 1}/${PROTECTIONS.length}: ${title}`)
            .setDescription(`${desc}${limitInfo}${current}\n\nتبين تفعّلينها بسيرفر **${guild.name}**؟`);

        if (!msg) msg = await channel.send({ embeds: [embed], components: [row] });
        else await msg.edit({ embeds: [embed], components: [row] });

        const click = await msg.awaitMessageComponent({
            componentType: ComponentType.Button, filter: i2 => i2.user.id === OWNER_ID, time: 60000
        }).catch(() => null);

        if (!click) {
            await msg.edit({ content: '⌛ انتهى الوقت، تم إلغاء الإعداد.', embeds: [], components: [] }).catch(() => {});
            return;
        }
        answers[key] = click.customId === 'anu_yes';
        await click.deferUpdate().catch(() => {});
    }

    store[guild.id] = { ...(store[guild.id] || {}), enabled: true, configured: true, protections: answers };
    persist();

    const summary = PROTECTIONS.map(([key, title]) => `${answers[key] ? '✅' : '❌'} ${title}`).join('\n');
    await sendToLogs(guild, new EmbedBuilder().setColor(0x57F287).setTitle('🛡️ تم تحديث إعدادات الحماية').setDescription(summary).setTimestamp());
    await msg.edit({
        embeds: [new EmbedBuilder().setColor(0x57F287).setTitle(`🛡️ تم تفعيل نظام الحماية لسيرفر ${guild.name}`).setDescription(summary)],
        components: []
    }).catch(() => {});
}

// سؤال نعم/لا. يرجع true / false، أو null لو انتهى الوقت
async function askYesNo(channel, text) {
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('anu_yes').setLabel('نعم').setStyle(ButtonStyle.Success).setEmoji('✅'),
        new ButtonBuilder().setCustomId('anu_no').setLabel('لا').setStyle(ButtonStyle.Secondary).setEmoji('❌')
    );
    const msg = await channel.send({ content: text, components: [row] });
    const click = await msg.awaitMessageComponent({
        componentType: ComponentType.Button, filter: i => i.user.id === OWNER_ID, time: 60000
    }).catch(() => null);
    if (!click) {
        await msg.edit({ content: '⌛ انتهى الوقت.', components: [] }).catch(() => {});
        return null;
    }
    const yes = click.customId === 'anu_yes';
    await click.update({ content: `${text}\n\n${yes ? '✅ نعم' : '❌ لا'}`, components: [] });
    return yes;
}

async function introSteps(channel, guild) {
    const on = await askYesNo(channel, `🛡️ هل تريدين تشغيل نظام الحماية لسيرفر **${guild.name}**؟`);
    if (!on) { if (on === false) await channel.send('❎ تم الإلغاء.'); return false; }

    const nuke = await askYesNo(channel,
        '🛡️ اختاري اللي تبين تشغيله:\n**Anti-Nuke** — حماية من النيوك وتغيير الرتب والصلاحيات وكل شي.\nتبين تشغيله؟');
    if (!nuke) { if (nuke === false) await channel.send('❎ تم الإلغاء.'); return false; }
    return true;
}

async function runWizard(message) {
    const client = message.client;
    const guilds = [...client.guilds.cache.values()];
    if (guilds.length === 0) {
        await message.reply('❌ | البوت مو موجود بأي سيرفر.');
        return;
    }

    let guild;
    if (guilds.length === 1) {
        guild = guilds[0];
    } else {
        const options = guilds.slice(0, 25).map(g => ({
            label: g.name.slice(0, 100), value: g.id, description: `الأعضاء: ${g.memberCount}`
        }));
        const menu = new StringSelectMenuBuilder().setCustomId('anu_guild').setPlaceholder('اختاري السيرفر').addOptions(options);
        const msg = await message.reply({
            content: '🛡️ اختاري السيرفر اللي تبين تظبطين حمايته:',
            components: [new ActionRowBuilder().addComponents(menu)]
        });
        const sel = await msg.awaitMessageComponent({
            componentType: ComponentType.StringSelect, filter: i => i.user.id === OWNER_ID, time: 60000
        }).catch(() => null);
        if (!sel) { await msg.edit({ content: '⌛ انتهى الوقت.', components: [] }).catch(() => {}); return; }

        guild = client.guilds.cache.get(sel.values[0]);
        await sel.update({ content: `✅ اخترتِ: **${guild.name}**`, components: [] });
    }

    const existing = store[guild.id];
    if (existing && existing.configured) {
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('anu_edit').setLabel('تعديل').setStyle(ButtonStyle.Primary).setEmoji('✏️'),
            new ButtonBuilder().setCustomId('anu_stop').setLabel('إيقاف الحماية').setStyle(ButtonStyle.Danger).setEmoji('⛔'),
            new ButtonBuilder().setCustomId('anu_cancel').setLabel('إلغاء').setStyle(ButtonStyle.Secondary).setEmoji('❎')
        );
        const status = existing.enabled ? '🟢 مفعّلة' : '🔴 موقوفة';
        const msg = await message.channel.send({
            content: `⚠️ فيه حماية معدّة لسيرفر **${guild.name}** بالفعل (الحالة: ${status}).\nوش تبين تسوين؟`,
            components: [row]
        });
        const click = await msg.awaitMessageComponent({
            componentType: ComponentType.Button, filter: i => i.user.id === OWNER_ID, time: 60000
        }).catch(() => null);

        if (!click) { await msg.edit({ content: '⌛ انتهى الوقت.', components: [] }).catch(() => {}); return; }

        if (click.customId === 'anu_cancel') {
            await click.update({ content: '❎ تم الإلغاء.', components: [] });
            return;
        }
        if (click.customId === 'anu_stop') {
            existing.enabled = false;
            persist();
            await sendToLogs(guild, new EmbedBuilder().setColor(0xED4245).setTitle('⛔ تم إيقاف الحماية').setDescription('تم إيقاف نظام الحماية بأمر من المالك.').setTimestamp());
            await click.update({ content: `⛔ تم إيقاف الحماية عن **${guild.name}**.`, components: [] });
            return;
        }
        await click.update({ content: `✏️ جاري تعديل حماية **${guild.name}**...`, components: [] });
    }

    if (!(await introSteps(message.channel, guild))) return;
    await stepByStep(message.channel, guild, existing);
}

// يختار السيرفر (أو يأخذ الوحيد)
async function pickGuild(message) {
    const client = message.client;
    const guilds = [...client.guilds.cache.values()];
    if (guilds.length === 0) {
        await message.reply('❌ | البوت مو موجود بأي سيرفر.');
        return null;
    }
    if (guilds.length === 1) return guilds[0];

    const options = guilds.slice(0, 25).map(g => ({
        label: g.name.slice(0, 100), value: g.id, description: `الأعضاء: ${g.memberCount}`
    }));
    const menu = new StringSelectMenuBuilder().setCustomId('anu_guild').setPlaceholder('اختاري السيرفر').addOptions(options);
    const msg = await message.reply({
        content: '🛡️ اختاري السيرفر:',
        components: [new ActionRowBuilder().addComponents(menu)]
    });
    const sel = await msg.awaitMessageComponent({
        componentType: ComponentType.StringSelect, filter: i => i.user.id === OWNER_ID, time: 60000
    }).catch(() => null);
    if (!sel) { await msg.edit({ content: '⌛ انتهى الوقت.', components: [] }).catch(() => {}); return null; }

    const guild = client.guilds.cache.get(sel.values[0]);
    await sel.update({ content: `✅ اخترتِ: **${guild.name}**`, components: [] });
    return guild;
}

// !sec_logs : تحديد روم لوقات الحماية
async function runLogsWizard(message) {
    const guild = await pickGuild(message);
    if (!guild) return;
    const channel = message.channel;

    const current = store[guild.id]?.logChannelId;
    if (current) {
        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('anu_edit').setLabel('تغيير الروم').setStyle(ButtonStyle.Primary).setEmoji('✏️'),
            new ButtonBuilder().setCustomId('anu_stop').setLabel('إيقاف اللوقات').setStyle(ButtonStyle.Danger).setEmoji('⛔'),
            new ButtonBuilder().setCustomId('anu_cancel').setLabel('إلغاء').setStyle(ButtonStyle.Secondary).setEmoji('❎')
        );
        const m = await channel.send({
            content: `⚠️ روم لوقات الحماية الحالي لسيرفر **${guild.name}**: <#${current}>\nوش تبين تسوين؟`,
            components: [row]
        });
        const click = await m.awaitMessageComponent({
            componentType: ComponentType.Button, filter: i => i.user.id === OWNER_ID, time: 60000
        }).catch(() => null);
        if (!click) { await m.edit({ content: '⌛ انتهى الوقت.', components: [] }).catch(() => {}); return; }

        if (click.customId === 'anu_cancel') { await click.update({ content: '❎ تم الإلغاء.', components: [] }); return; }
        if (click.customId === 'anu_stop') {
            delete store[guild.id].logChannelId;
            persist();
            await click.update({ content: `⛔ تم إيقاف لوقات الحماية عن **${guild.name}**.`, components: [] });
            return;
        }
        await click.update({ content: '✏️ اختاري الروم الجديد:', components: [] });
    }

    // اختيار الروم
    const menu = new ChannelSelectMenuBuilder()
        .setCustomId('anu_logch')
        .setPlaceholder('اختاري روم اللوقات')
        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    const pm = await channel.send({
        content: `📋 اختاري روم لوقات الحماية لسيرفر **${guild.name}** (لازم يكون الروم من نفس السيرفر):`,
        components: [new ActionRowBuilder().addComponents(menu)]
    });
    const sel = await pm.awaitMessageComponent({
        componentType: ComponentType.ChannelSelect, filter: i => i.user.id === OWNER_ID, time: 60000
    }).catch(() => null);
    if (!sel) { await pm.edit({ content: '⌛ انتهى الوقت.', components: [] }).catch(() => {}); return; }

    const chosen = guild.channels.cache.get(sel.values[0]);
    if (!chosen) {
        await sel.update({ content: '❌ | هذا الروم مو من سيرفر **' + guild.name + '**، اكتبي `!sec_logs` وجرّبي من جديد.', components: [] });
        return;
    }
    const perms = chosen.permissionsFor(guild.members.me);
    const missing = [
        [PermissionFlagsBits.ViewChannel, 'View Channel'],
        [PermissionFlagsBits.SendMessages, 'Send Messages'],
        [PermissionFlagsBits.EmbedLinks, 'Embed Links']
    ].filter(([bit]) => !perms || !perms.has(bit)).map(x => x[1]);
    if (missing.length) {
        await sel.update({ content: `❌ | البوت ما عنده صلاحية (${missing.join('، ')}) بالروم ${chosen}. عطيه الصلاحيات وجرّبي من جديد.`, components: [] });
        return;
    }

    // تأكيد
    const confirmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('anu_yes').setLabel('نعم').setStyle(ButtonStyle.Success).setEmoji('✅'),
        new ButtonBuilder().setCustomId('anu_no').setLabel('لا').setStyle(ButtonStyle.Secondary).setEmoji('❌')
    );
    await sel.update({
        content: `⚠️ هل أنتِ متأكدة إنك تبين كل لوقات الحماية (تحذيرات، عقوبات، إرجاع، تغيير الإعدادات) تجي بروم ${chosen}؟`,
        components: [confirmRow]
    });
    const click = await pm.awaitMessageComponent({
        componentType: ComponentType.Button, filter: i => i.user.id === OWNER_ID, time: 60000
    }).catch(() => null);
    if (!click) { await pm.edit({ content: '⌛ انتهى الوقت.', components: [] }).catch(() => {}); return; }

    if (click.customId === 'anu_no') {
        await click.update({ content: '❎ تم الإلغاء.', components: [] });
        return;
    }

    store[guild.id] = { ...(store[guild.id] || {}), logChannelId: chosen.id };
    persist();
    await click.update({ content: `✅ تم! لوقات الحماية لسيرفر **${guild.name}** بتجي بروم ${chosen}.`, components: [] });
    await sendToLogs(guild, new EmbedBuilder().setColor(0x57F287).setTitle('📋 تم تفعيل لوقات الحماية').setDescription('من الحين كل شي يسويه نظام الحماية بيجي هنا.').setTimestamp());
}

async function handleMessage(message) {
    if (message.author.bot) return false;
    const content = normTrig(message.content);
    if (content !== TRIGGER && content !== TRIGGER_LOGS) return false;
    if (message.author.id !== OWNER_ID) return true; // الأوامر سرية، نتجاهل غير المالك بصمت

    try {
        if (content === TRIGGER_LOGS) await runLogsWizard(message);
        else await runWizard(message);
    } catch (e) {
        console.error('خطأ في إعداد نظام الحماية:', e);
        await message.channel.send('❌ | صار خطأ أثناء الإعداد.').catch(() => {});
    }
    return true;
}

module.exports = { register, handleMessage };
