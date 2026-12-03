const {
  EmbedBuilder,
  PermissionsBitField,
  PermissionFlagsBits,
  ChannelType,
  SlashCommandBuilder,
  AuditLogEvent
} = require('discord.js');
const fs = require('fs');
const path = require('path');

const SETTINGS_FILE = path.join(__dirname, 'guild_settings.json');

const LOG_TYPES = [
  { key: 'messageDelete', name: 'حذف الرسائل', icon: '🗑️', desc: 'تسجيل الرسائل المحذوفة مع اسم المنفذ إن وجد.' },
  { key: 'messageUpdate', name: 'تعديل الرسائل', icon: '✏️', desc: 'تسجيل الرسائل قبل وبعد التعديل.' },
  { key: 'voiceStateUpdate', name: 'الرومات الصوتية', icon: '🔊', desc: 'دخول وخروج وتنقل الأعضاء بين الرومات الصوتية.' },
  { key: 'memberKick', name: 'طرد الأعضاء', icon: '👢', desc: 'تسجيل حالات الطرد مع المسؤول والسبب.' },
  { key: 'memberBan', name: 'الحظر وفك الحظر', icon: '🔨', desc: 'تسجيل الباند والأنباند مع المسؤول والسبب.' },
  { key: 'memberTimeout', name: 'التايم أوت', icon: '⏳', desc: 'تسجيل إعطاء وإزالة التايم أوت.' },
  { key: 'memberJoinLeave', name: 'دخول وخروج الأعضاء', icon: '🚪', desc: 'تسجيل دخول وخروج الأعضاء من السيرفر.' },
  { key: 'memberUpdate', name: 'الرتب والأسماء', icon: '🏷️', desc: 'تغيير الرتب أو النكنيم للأعضاء.' },
  { key: 'channelUpdate', name: 'الرومات', icon: '📁', desc: 'إنشاء وحذف وتعديل الرومات.' },
  { key: 'roleUpdate', name: 'إدارة الرتب', icon: '🎭', desc: 'إنشاء وحذف وتعديل الرتب.' }
];

// ---------------------------------------------------------------------------
// التخزين
// ---------------------------------------------------------------------------
function loadSettings() {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {};
  } catch {
    return {};
  }
}

function saveSettings(data) {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error('logs: فشل حفظ الإعدادات:', e.message);
  }
}

const store = loadSettings();
let initialized = false;

// ---------------------------------------------------------------------------
// أدوات الصلاحيات (مُصدَّرة للاستخدام الخارجي)
// ---------------------------------------------------------------------------
async function getMemberRoleStatus(guild, userId) {
  if (!guild) return { inGuild: false, isAdmin: false, member: null };
  try {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return { inGuild: false, isAdmin: false, member: null };
    const isAdmin =
      member.permissions.has(PermissionsBitField.Flags.Administrator) ||
      member.permissions.has(PermissionsBitField.Flags.ManageGuild);
    return { inGuild: true, isAdmin, member };
  } catch {
    return { inGuild: false, isAdmin: false, member: null };
  }
}

async function getUserGuildsWithRoles(client, userId) {
  const result = [];
  for (const guild of client.guilds.cache.values()) {
    const status = await getMemberRoleStatus(guild, userId);
    if (status.inGuild) {
      result.push({
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL({ size: 128 }),
        isAdmin: status.isAdmin,
        roleLabel: status.isAdmin ? 'أدمن' : 'عضو'
      });
    }
  }
  return result;
}

async function requireAdminInGuild(guild, userId) {
  const status = await getMemberRoleStatus(guild, userId);
  if (!status.inGuild) return { ok: false, reason: 'أنت لست عضواً في هذا السيرفر.' };
  if (!status.isAdmin) {
    return { ok: false, reason: 'هذا النظام مخصص للأدمن فقط. كعضو عادي لا يعمل معك أي أمر إداري.' };
  }
  return { ok: true, member: status.member };
}

// ---------------------------------------------------------------------------
// الإعداد التلقائي: يختار فقط روم اسمه يشبه logs، وإلا يبقى معطل لحد ما يستخدم /logs setup
// ---------------------------------------------------------------------------
function findAutoLogChannel(guild) {
  if (!guild || !guild.members.me) return null;
  const candidates = guild.channels.cache.filter(
    c =>
      c.type === ChannelType.GuildText &&
      /(^|[-_ ])(logs?|audit|سجل|السجلات|لوق)/i.test(c.name) &&
      c.permissionsFor(guild.members.me)?.has([
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.EmbedLinks
      ])
  );
  return candidates.first() || null;
}

function autoSetupGuildLogs(guild) {
  if (!guild) return {};
  const current = store[guild.id] || {};
  const autoCh = findAutoLogChannel(guild);
  const updated = { ...current };

  for (const t of LOG_TYPES) {
    const existing = updated[t.key];
    const valid = existing?.channel_id && guild.channels.cache.has(existing.channel_id);
    if (valid) {
      updated[t.key] = { enabled: existing.enabled !== false, channel_id: existing.channel_id };
    } else if (autoCh) {
      updated[t.key] = { enabled: true, channel_id: autoCh.id };
    } else {
      updated[t.key] = { enabled: false, channel_id: null };
    }
  }
  store[guild.id] = updated;
  return updated;
}

// ---------------------------------------------------------------------------
// أدوات داخلية
// ---------------------------------------------------------------------------
async function sendLog(guild, typeKey, embed) {
  try {
    if (!guild) return;
    try {
      const bc = require('./botControl.js');
      if (bc && typeof bc.isGuildDisabled === 'function' && bc.isGuildDisabled(guild.id)) return;
    } catch {}

    if (!store[guild.id]) {
      autoSetupGuildLogs(guild);
      saveSettings(store);
    }
    const cfg = store[guild.id]?.[typeKey];
    if (!cfg || cfg.enabled === false || !cfg.channel_id) return;

    const channel =
      guild.channels.cache.get(cfg.channel_id) ||
      (await guild.channels.fetch(cfg.channel_id).catch(() => null));
    if (!channel || !channel.isTextBased()) return;

    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  } catch (e) {
    console.error(`logs: فشل إرسال لوق (${typeKey}):`, e.message);
  }
}

// يجيب آخر سجل تدقيق يطابق الشروط (يحتاج صلاحية View Audit Log)
async function findAudit(guild, type, targetId, maxAgeMs = 10000, filter = null) {
  try {
    const me = guild.members.me;
    if (!me || !me.permissions.has(PermissionsBitField.Flags.ViewAuditLog)) return null;
    const logs = await guild.fetchAuditLogs({ type, limit: 8 });
    return (
      logs.entries.find(
        e =>
          (!targetId || e.target?.id === targetId) &&
          Date.now() - e.createdTimestamp < maxAgeMs &&
          (!filter || filter(e))
      ) || null
    );
  } catch {
    return null;
  }
}

function who(entry) {
  if (!entry || !entry.executor) return 'غير معروف';
  return `<@${entry.executor.id}> (${entry.executor.tag || entry.executor.username})`;
}

function mk(color, title, description) {
  const e = new EmbedBuilder().setColor(color).setTitle(title).setTimestamp();
  if (description) e.setDescription(String(description).slice(0, 4000));
  return e;
}

const cut = (s, n = 1024) => String(s ?? '').slice(0, n) || '*فارغ*';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// تشغيل مستمعات اللوق (تُستدعى مرة وحدة)
// ---------------------------------------------------------------------------
function initLogs(client) {
  if (initialized) return;
  initialized = true;

  for (const guild of client.guilds.cache.values()) autoSetupGuildLogs(guild);
  saveSettings(store);

  client.on('guildCreate', guild => {
    autoSetupGuildLogs(guild);
    saveSettings(store);
  });

  // ---------- الرسائل ----------
  client.on('messageDelete', async message => {
    try {
      if (!message.guild || message.author?.bot) return;
      const entry = message.author
        ? await findAudit(message.guild, AuditLogEvent.MessageDelete, message.author.id, 6000,
            e => !e.extra?.channel || e.extra.channel.id === message.channelId)
        : null;

      const embed = mk(0xed4245, '🗑️ تم حذف رسالة').addFields(
        { name: 'الكاتب', value: message.author ? `<@${message.author.id}> (${message.author.tag})` : 'غير معروف (رسالة قديمة)', inline: true },
        { name: 'الروم', value: `<#${message.channelId}>`, inline: true },
        { name: 'المنفذ', value: entry ? who(entry) : 'الكاتب نفسه أو غير معروف', inline: true },
        { name: 'المحتوى', value: cut(message.content || '*لا يوجد نص / غير متوفر*') }
      );
      if (message.attachments?.size) {
        embed.addFields({ name: 'المرفقات', value: cut([...message.attachments.values()].map(a => a.url).join('\n')) });
      }
      await sendLog(message.guild, 'messageDelete', embed);
    } catch (e) { console.error('logs messageDelete:', e.message); }
  });

  client.on('messageUpdate', async (oldMsg, newMsg) => {
    try {
      if (!newMsg.guild || newMsg.author?.bot) return;
      if (oldMsg.content == null || newMsg.content == null) return;
      if (oldMsg.content === newMsg.content) return;
      const embed = mk(0xfaa61a, '✏️ تم تعديل رسالة').addFields(
        { name: 'الكاتب', value: `<@${newMsg.author.id}> (${newMsg.author.tag})`, inline: true },
        { name: 'الروم', value: `<#${newMsg.channelId}>`, inline: true },
        { name: 'الرابط', value: `[اضغط هنا](${newMsg.url})`, inline: true },
        { name: 'قبل التعديل', value: cut(oldMsg.content) },
        { name: 'بعد التعديل', value: cut(newMsg.content) }
      );
      await sendLog(newMsg.guild, 'messageUpdate', embed);
    } catch (e) { console.error('logs messageUpdate:', e.message); }
  });

  // ---------- الصوت ----------
  client.on('voiceStateUpdate', async (oldState, newState) => {
    try {
      const guild = newState.guild || oldState.guild;
      const user = newState.member?.user || oldState.member?.user;
      if (!guild || !user || user.bot) return;

      let desc = null;
      if (!oldState.channelId && newState.channelId) {
        desc = `📥 دخل <@${user.id}> إلى <#${newState.channelId}>`;
      } else if (oldState.channelId && !newState.channelId) {
        desc = `📤 خرج <@${user.id}> من <#${oldState.channelId}>`;
      } else if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
        desc = `🔀 انتقل <@${user.id}> من <#${oldState.channelId}> إلى <#${newState.channelId}>`;
      }
      if (!desc) return;
      await sendLog(guild, 'voiceStateUpdate', mk(0x5865f2, '🔊 تحديث الرومات الصوتية', desc));
    } catch (e) { console.error('logs voiceStateUpdate:', e.message); }
  });

  // ---------- دخول / خروج / طرد ----------
  client.on('guildMemberAdd', async member => {
    try {
      const embed = mk(0x3ba55d, '📥 دخول عضو جديد',
        `انضم <@${member.id}> (${member.user.tag}) إلى السيرفر.\nعدد الأعضاء: **${member.guild.memberCount}**`);
      await sendLog(member.guild, 'memberJoinLeave', embed);
    } catch (e) { console.error('logs guildMemberAdd:', e.message); }
  });

  client.on('guildMemberRemove', async member => {
    try {
      await sleep(1200); // ننتظر ظهور سجل التدقيق
      const kick = await findAudit(member.guild, AuditLogEvent.MemberKick, member.id, 10000);
      if (kick) {
        const embed = mk(0xe67e22, '👢 تم طرد عضو').addFields(
          { name: 'العضو', value: `<@${member.id}> (${member.user?.tag || member.id})`, inline: true },
          { name: 'المسؤول', value: who(kick), inline: true },
          { name: 'السبب', value: cut(kick.reason || 'بدون سبب') }
        );
        await sendLog(member.guild, 'memberKick', embed);
        return;
      }
      const embed = mk(0x9aa1b0, '📤 خروج عضو',
        `غادر <@${member.id}> (${member.user?.tag || member.id}) السيرفر.`);
      await sendLog(member.guild, 'memberJoinLeave', embed);
    } catch (e) { console.error('logs guildMemberRemove:', e.message); }
  });

  // ---------- الحظر ----------
  client.on('guildBanAdd', async ban => {
    try {
      await sleep(800);
      const entry = await findAudit(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id, 10000);
      let reason = ban.reason;
      if (reason === undefined || ban.partial) {
        const full = await ban.fetch().catch(() => null);
        reason = full?.reason ?? null;
      }
      const embed = mk(0xed4245, '🔨 تم حظر عضو').addFields(
        { name: 'العضو', value: `<@${ban.user.id}> (${ban.user.tag})`, inline: true },
        { name: 'المسؤول', value: who(entry), inline: true },
        { name: 'السبب', value: cut(reason || entry?.reason || 'بدون سبب') }
      );
      await sendLog(ban.guild, 'memberBan', embed);
    } catch (e) { console.error('logs guildBanAdd:', e.message); }
  });

  client.on('guildBanRemove', async ban => {
    try {
      await sleep(800);
      const entry = await findAudit(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id, 10000);
      const embed = mk(0x3ba55d, '🔓 تم فك الحظر عن عضو').addFields(
        { name: 'العضو', value: `<@${ban.user.id}> (${ban.user.tag})`, inline: true },
        { name: 'المسؤول', value: who(entry), inline: true }
      );
      await sendLog(ban.guild, 'memberBan', embed);
    } catch (e) { console.error('logs guildBanRemove:', e.message); }
  });

  // ---------- تحديث العضو: نكنيم / رتب / تايم أوت ----------
  client.on('guildMemberUpdate', async (oldMember, newMember) => {
    try {
      if (oldMember.partial) return;
      const guild = newMember.guild;

      if (oldMember.nickname !== newMember.nickname) {
        const embed = mk(0x5865f2, '🏷️ تغيير اسم مستعار').addFields(
          { name: 'العضو', value: `<@${newMember.id}>`, inline: true },
          { name: 'القديم', value: oldMember.nickname || '*بدون*', inline: true },
          { name: 'الجديد', value: newMember.nickname || '*بدون*', inline: true }
        );
        await sendLog(guild, 'memberUpdate', embed);
      }

      const oldRoles = new Set(oldMember.roles.cache.keys());
      const newRoles = new Set(newMember.roles.cache.keys());
      const added = [...newRoles].filter(id => !oldRoles.has(id));
      const removed = [...oldRoles].filter(id => !newRoles.has(id));
      if (added.length || removed.length) {
        await sleep(600);
        const entry = await findAudit(guild, AuditLogEvent.MemberRoleUpdate, newMember.id, 8000);
        const lines = [];
        if (added.length) lines.push(`➕ تمت إضافة: ${added.map(id => `<@&${id}>`).join(', ')}`);
        if (removed.length) lines.push(`➖ تمت إزالة: ${removed.map(id => `<@&${id}>`).join(', ')}`);
        const embed = mk(0x5865f2, '🎭 تحديث رتب عضو').addFields(
          { name: 'العضو', value: `<@${newMember.id}>`, inline: true },
          { name: 'المنفذ', value: who(entry), inline: true },
          { name: 'التغييرات', value: cut(lines.join('\n')) }
        );
        await sendLog(guild, 'memberUpdate', embed);
      }

      const oldT = oldMember.communicationDisabledUntilTimestamp || null;
      const newT = newMember.communicationDisabledUntilTimestamp || null;
      if (oldT !== newT) {
        await sleep(600);
        const entry = await findAudit(guild, AuditLogEvent.MemberUpdate, newMember.id, 8000,
          e => e.changes?.some(c => c.key === 'communication_disabled_until'));
        const active = newT && newT > Date.now();
        const embed = mk(active ? 0xe67e22 : 0x3ba55d, active ? '⏳ تم إعطاء تايم أوت' : '✅ تمت إزالة التايم أوت').addFields(
          { name: 'العضو', value: `<@${newMember.id}> (${newMember.user.tag})`, inline: true },
          { name: 'المسؤول', value: who(entry), inline: true }
        );
        if (active) embed.addFields({ name: 'ينتهي', value: `<t:${Math.floor(newT / 1000)}:R>`, inline: true });
        if (entry?.reason) embed.addFields({ name: 'السبب', value: cut(entry.reason) });
        await sendLog(guild, 'memberTimeout', embed);
      }
    } catch (e) { console.error('logs guildMemberUpdate:', e.message); }
  });

  // ---------- الرومات ----------
  client.on('channelCreate', async channel => {
    try {
      if (!channel.guild) return;
      await sleep(600);
      const entry = await findAudit(channel.guild, AuditLogEvent.ChannelCreate, channel.id, 8000);
      const embed = mk(0x3ba55d, '📁 تم إنشاء روم').addFields(
        { name: 'الروم', value: `<#${channel.id}> (${channel.name})`, inline: true },
        { name: 'المنفذ', value: who(entry), inline: true }
      );
      await sendLog(channel.guild, 'channelUpdate', embed);
    } catch (e) { console.error('logs channelCreate:', e.message); }
  });

  client.on('channelDelete', async channel => {
    try {
      if (!channel.guild) return;
      await sleep(600);
      const entry = await findAudit(channel.guild, AuditLogEvent.ChannelDelete, channel.id, 8000);
      const embed = mk(0xed4245, '🗑️ تم حذف روم').addFields(
        { name: 'الروم', value: `**${channel.name}** (${channel.id})`, inline: true },
        { name: 'المنفذ', value: who(entry), inline: true }
      );
      await sendLog(channel.guild, 'channelUpdate', embed);
    } catch (e) { console.error('logs channelDelete:', e.message); }
  });

  client.on('channelUpdate', async (oldCh, newCh) => {
    try {
      if (!newCh.guild) return;
      const changes = [];
      if (oldCh.name !== newCh.name) changes.push(`**الاسم:** ${oldCh.name} ← ${newCh.name}`);
      if ((oldCh.topic || '') !== (newCh.topic || '')) changes.push(`**الوصف:** ${cut(oldCh.topic || 'بدون', 200)} ← ${cut(newCh.topic || 'بدون', 200)}`);
      if (oldCh.rateLimitPerUser !== newCh.rateLimitPerUser) changes.push(`**السلو مود:** ${oldCh.rateLimitPerUser ?? 0}s ← ${newCh.rateLimitPerUser ?? 0}s`);
      if (oldCh.nsfw !== newCh.nsfw) changes.push(`**NSFW:** ${oldCh.nsfw ? 'نعم' : 'لا'} ← ${newCh.nsfw ? 'نعم' : 'لا'}`);
      if (oldCh.parentId !== newCh.parentId) changes.push(`**الكاتيجوري:** ${oldCh.parentId ? `<#${oldCh.parentId}>` : 'بدون'} ← ${newCh.parentId ? `<#${newCh.parentId}>` : 'بدون'}`);
      if (!changes.length) return;
      await sleep(600);
      const entry = await findAudit(newCh.guild, AuditLogEvent.ChannelUpdate, newCh.id, 8000);
      const embed = mk(0xfaa61a, '📝 تم تعديل روم').addFields(
        { name: 'الروم', value: `<#${newCh.id}>`, inline: true },
        { name: 'المنفذ', value: who(entry), inline: true },
        { name: 'التغييرات', value: cut(changes.join('\n')) }
      );
      await sendLog(newCh.guild, 'channelUpdate', embed);
    } catch (e) { console.error('logs channelUpdate:', e.message); }
  });

  // ---------- الرتب ----------
  client.on('roleCreate', async role => {
    try {
      await sleep(600);
      const entry = await findAudit(role.guild, AuditLogEvent.RoleCreate, role.id, 8000);
      const embed = mk(0x3ba55d, '🎭 تم إنشاء رتبة').addFields(
        { name: 'الرتبة', value: `<@&${role.id}> (${role.name})`, inline: true },
        { name: 'المنفذ', value: who(entry), inline: true }
      );
      await sendLog(role.guild, 'roleUpdate', embed);
    } catch (e) { console.error('logs roleCreate:', e.message); }
  });

  client.on('roleDelete', async role => {
    try {
      await sleep(600);
      const entry = await findAudit(role.guild, AuditLogEvent.RoleDelete, role.id, 8000);
      const embed = mk(0xed4245, '🗑️ تم حذف رتبة').addFields(
        { name: 'الرتبة', value: `**${role.name}** (${role.id})`, inline: true },
        { name: 'المنفذ', value: who(entry), inline: true }
      );
      await sendLog(role.guild, 'roleUpdate', embed);
    } catch (e) { console.error('logs roleDelete:', e.message); }
  });

  client.on('roleUpdate', async (oldRole, newRole) => {
    try {
      const changes = [];
      if (oldRole.name !== newRole.name) changes.push(`**الاسم:** ${oldRole.name} ← ${newRole.name}`);
      if (oldRole.hexColor !== newRole.hexColor) changes.push(`**اللون:** ${oldRole.hexColor} ← ${newRole.hexColor}`);
      if (oldRole.hoist !== newRole.hoist) changes.push(`**فصل بالقائمة:** ${oldRole.hoist ? 'نعم' : 'لا'} ← ${newRole.hoist ? 'نعم' : 'لا'}`);
      if (oldRole.mentionable !== newRole.mentionable) changes.push(`**قابلة للمنشن:** ${oldRole.mentionable ? 'نعم' : 'لا'} ← ${newRole.mentionable ? 'نعم' : 'لا'}`);
      if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) {
        const addedP = newRole.permissions.missing(oldRole.permissions);
        const removedP = oldRole.permissions.missing(newRole.permissions);
        if (addedP.length) changes.push(`**صلاحيات مضافة:** ${addedP.join(', ')}`);
        if (removedP.length) changes.push(`**صلاحيات محذوفة:** ${removedP.join(', ')}`);
      }
      if (!changes.length) return;
      await sleep(600);
      const entry = await findAudit(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id, 8000);
      const embed = mk(0xfaa61a, '📝 تم تعديل رتبة').addFields(
        { name: 'الرتبة', value: `<@&${newRole.id}>`, inline: true },
        { name: 'المنفذ', value: who(entry), inline: true },
        { name: 'التغييرات', value: cut(changes.join('\n')) }
      );
      await sendLog(newRole.guild, 'roleUpdate', embed);
    } catch (e) { console.error('logs roleUpdate:', e.message); }
  });

  console.log('✅ نظام اللوقات (logs) شغال');
}

// ---------------------------------------------------------------------------
// أمر /logs
// ---------------------------------------------------------------------------
const typeChoices = LOG_TYPES.map(t => ({ name: `${t.icon} ${t.name}`, value: t.key }));

const logsCommand = new SlashCommandBuilder()
  .setName('logs')
  .setDescription('إدارة نظام اللوقات (السجلات) للسيرفر')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand(s =>
    s.setName('setup')
      .setDescription('تفعيل كل أنواع اللوقات في روم واحد')
      .addChannelOption(o =>
        o.setName('channel').setDescription('روم اللوقات').addChannelTypes(ChannelType.GuildText).setRequired(true)))
  .addSubcommand(s =>
    s.setName('set')
      .setDescription('تحديد روم لنوع معين من اللوقات')
      .addStringOption(o =>
        o.setName('type').setDescription('نوع اللوق').setRequired(true).addChoices(...typeChoices))
      .addChannelOption(o =>
        o.setName('channel').setDescription('الروم').addChannelTypes(ChannelType.GuildText).setRequired(true)))
  .addSubcommand(s =>
    s.setName('toggle')
      .setDescription('تشغيل أو إيقاف نوع لوق')
      .addStringOption(o =>
        o.setName('type').setDescription('نوع اللوق').setRequired(true)
          .addChoices({ name: '📋 الكل', value: 'all' }, ...typeChoices))
      .addBooleanOption(o =>
        o.setName('enabled').setDescription('تشغيل (true) أو إيقاف (false)').setRequired(true)))
  .addSubcommand(s => s.setName('status').setDescription('عرض حالة اللوقات الحالية'));

async function handleLogs(interaction) {
  try {
    if (!interaction.guild) {
      return interaction.reply({ content: '❌ هذا الأمر داخل السيرفر فقط.', ephemeral: true });
    }
    const isAdmin =
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (!isAdmin) {
      return interaction.reply({ content: '❌ هذا الأمر للأدمن فقط.', ephemeral: true });
    }

    const guild = interaction.guild;
    if (!store[guild.id]) autoSetupGuildLogs(guild);
    const cfg = store[guild.id];
    const sub = interaction.options.getSubcommand();

    if (sub === 'setup') {
      const channel = interaction.options.getChannel('channel');
      for (const t of LOG_TYPES) cfg[t.key] = { enabled: true, channel_id: channel.id };
      saveSettings(store);
      return interaction.reply({ content: `✅ تم تفعيل كل اللوقات (${LOG_TYPES.length} نوع) في ${channel}`, ephemeral: true });
    }

    if (sub === 'set') {
      const type = interaction.options.getString('type');
      const channel = interaction.options.getChannel('channel');
      cfg[type] = { enabled: true, channel_id: channel.id };
      saveSettings(store);
      const t = LOG_TYPES.find(x => x.key === type);
      return interaction.reply({ content: `✅ لوق **${t.name}** صار في ${channel}`, ephemeral: true });
    }

    if (sub === 'toggle') {
      const type = interaction.options.getString('type');
      const enabled = interaction.options.getBoolean('enabled');
      const keys = type === 'all' ? LOG_TYPES.map(t => t.key) : [type];
      let noChannel = 0;
      for (const k of keys) {
        cfg[k] = { enabled, channel_id: cfg[k]?.channel_id || null };
        if (enabled && !cfg[k].channel_id) noChannel++;
      }
      saveSettings(store);
      let msg = `✅ ${enabled ? 'تم تشغيل' : 'تم إيقاف'} ${type === 'all' ? 'كل اللوقات' : `لوق **${LOG_TYPES.find(x => x.key === type).name}**`}`;
      if (noChannel) msg += `\n⚠️ ${noChannel} نوع بدون روم محدد، استخدم /logs setup أو /logs set.`;
      return interaction.reply({ content: msg, ephemeral: true });
    }

    if (sub === 'status') {
      const lines = LOG_TYPES.map(t => {
        const c = cfg[t.key];
        const state = c?.enabled && c?.channel_id ? '🟢' : '🔴';
        const ch = c?.channel_id ? `<#${c.channel_id}>` : 'غير محدد';
        return `${state} ${t.icon} **${t.name}** ← ${ch}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle('📋 حالة اللوقات')
        .setDescription(lines.join('\n'))
        .setFooter({ text: '🟢 شغال | 🔴 متوقف أو بدون روم' });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }
  } catch (e) {
    console.error('logs command:', e);
    try {
      const msg = { content: '❌ صار خطأ داخلي أثناء تنفيذ الأمر.', ephemeral: true };
      if (interaction.deferred || interaction.replied) await interaction.followUp(msg);
      else await interaction.reply(msg);
    } catch {}
  }
}

module.exports = {
  LOG_TYPES,
  loadSettings,
  saveSettings,
  getMemberRoleStatus,
  getUserGuildsWithRoles,
  requireAdminInGuild,
  initLogs,
  logsCommand,
  handleLogs
};
