// cogs/lineBots.js — discord.js v14 + Node 18+ (التشغيل الفعلي للكلاينت يحتاج Windows)
// متوافق مع نظام الربط التلقائي بـ index.js (SlashCommandBuilder + handleXxx)
const {
  SlashCommandBuilder, EmbedBuilder, ModalBuilder, TextInputBuilder,
  TextInputStyle, ActionRowBuilder, PermissionFlagsBits,
} = require('discord.js');
const fs = require('fs');
const path = require('path');
const { exec, execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

const MAX_WAIT = 60 * 60 * 1000;      // ساعة كاملة
const JOIN_TIMEOUT = 5 * 60 * 1000;   // مهلة كل محاولة دخول (طويلة للجهاز/البنق الضعيف)
const MAX_ATTEMPTS = 3;               // عدد محاولات الدخول لكل بوت
const MAX_BOTS = Number(process.env.LINEBOTS_MAX) || 5; // أقصى عدد بوتات بنفس الوقت (حسب قوة الجهاز)
const TICK = 20 * 1000;               // فحص كل 20 ثانية
const LAUNCH_GAP = 10 * 1000;         // فاصل بعد ما ينتهي دخول بوت قبل تشغيل اللي بعده

const bots = new Map();               // username(lowercase) -> bot  (بالذاكرة فقط)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- Roblox helpers ---------------- */
async function rbx(cookie, url, { method = 'GET', body, headers = {}, csrf } = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      ...(cookie ? { Cookie: `.ROBLOSECURITY=${cookie}` } : {}),
      'Content-Type': 'application/json',
      ...(csrf ? { 'x-csrf-token': csrf } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const token = res.headers.get('x-csrf-token');
  if (res.status === 403 && token && !csrf) {
    return rbx(cookie, url, { method, body, headers, csrf: token });
  }
  return res;
}

async function getUser(cookie) {
  const r = await rbx(cookie, 'https://users.roblox.com/v1/users/authenticated');
  if (!r.ok) throw new Error('الكوكي (.ROBLOSECURITY) غلط أو منتهي');
  return r.json(); // {id, name}
}

// تسجيل دخول باليوزر والباسورد (حسابات بدون تحقق بخطوتين) ويرجع كوكي الجلسة
async function loginWithPassword(username, password) {
  const res = await rbx('', 'https://auth.roblox.com/v2/login', {
    method: 'POST', body: { ctype: 'Username', cvalue: username, password },
  });
  const j = await res.json().catch(() => ({}));
  if (j.twoStepVerificationData) throw new Error('الحساب عليه تحقق بخطوتين');
  if (!res.ok) {
    if (res.headers.get('rblx-challenge-type') || j.errors?.[0]?.code === 0)
      throw new Error('روبلوكس طلب كابتشا لهذا الدخول. جرّب مرة ثانية بعد شوي أو حط الكوكي يدوياً بالخانة الاختيارية');
    if (j.errors?.[0]?.code === 1) throw new Error('اليوزر أو الباسورد غلط');
    throw new Error(`فشل تسجيل الدخول: ${j.errors?.[0]?.message || res.status}`);
  }
  const c = (res.headers.getSetCookie?.() || []).find((x) => x.startsWith('.ROBLOSECURITY='));
  if (!c) throw new Error('تم الدخول بس ما رجع كوكي الجلسة');
  return c.split(';')[0].slice('.ROBLOSECURITY='.length);
}

// يدعم: share?code=..&type=ExperienceInvite/Server ، privateServerLinkCode ، gameInstanceId (مثل روابط RoQoL)
async function resolveTarget(cookie, link) {
  const u = new URL(link.trim());
  const q = u.searchParams;
  if (u.pathname.startsWith('/share')) {
    const r = await rbx(cookie, 'https://apis.roblox.com/sharelinks/v1/resolve-link', {
      method: 'POST',
      body: { linkId: q.get('code'), linkType: q.get('type') },
    });
    const j = await r.json();
    console.log('[lineBots] resolve-link:', JSON.stringify(j)); // للتأكد من أسماء الحقول
    const e = j.experienceInviteData, p = j.privateServerInviteData;
    if (e?.placeId && e?.instanceId) return { kind: 'job', placeId: e.placeId, jobId: e.instanceId };
    if (p?.placeId && p?.linkCode) return { kind: 'private', placeId: p.placeId, linkCode: p.linkCode };
    throw new Error('الرابط منتهي أو ما أكدر أحدد السيرفر منه');
  }
  const placeId = q.get('placeId') || u.pathname.match(/\/games\/(\d+)/)?.[1];
  if (q.get('privateServerLinkCode')) return { kind: 'private', placeId, linkCode: q.get('privateServerLinkCode') };
  if (q.get('gameInstanceId') && placeId) return { kind: 'job', placeId, jobId: q.get('gameInstanceId') };
  throw new Error('صيغة الرابط غير مدعومة');
}

async function getPresence(bot) {
  const r = await rbx(bot.cookie, 'https://presence.roblox.com/v1/presence/users', {
    method: 'POST', body: { userIds: [bot.userId] },
  });
  const j = await r.json();
  return j.userPresences?.[0] || {};
}

/* ---------------- تشغيل/إيقاف الكلاينت ---------------- */
function launcherUrl(bot) {
  const t = bot.target;
  const base = 'https://assetgame.roblox.com/game/PlaceLauncher.ashx?';
  if (t.kind === 'job') {
    return `${base}request=RequestGameJob&browserTrackerId=${bot.tracker}&placeId=${t.placeId}&gameId=${t.jobId}&isPlayTogetherGame=false`;
  }
  return `${base}request=RequestPrivateGame&browserTrackerId=${bot.tracker}&placeId=${t.placeId}&linkCode=${t.linkCode}`;
}

async function launch(bot) {
  if (process.platform !== 'win32') throw new Error('لازم البوت يشتغل على جهاز/سيرفر Windows حتى يفتح Roblox');
  const r = await rbx(bot.cookie, 'https://auth.roblox.com/v1/authentication-ticket', {
    method: 'POST', headers: { Referer: 'https://www.roblox.com/' },
  });
  const ticket = r.headers.get('rbx-authentication-ticket');
  if (!ticket) throw new Error('ما كدرت أجيب تذكرة الدخول (الكوكي منتهي؟)');
  bot.attempts = (bot.attempts || 0) + 1;
  bot.logFile = null;
  bot.tracker = String(Math.floor(Math.random() * 9e10) + 1e11);
  bot.launchedAt = Date.now();
  const uri = `roblox-player:1+launchmode:play+gameinfo:${ticket}+launchtime:${Date.now()}` +
    `+placelauncherurl:${encodeURIComponent(launcherUrl(bot))}+browsertrackerid:${bot.tracker}` +
    `+robloxLocale:en_us+gameLocale:en_us`;
  exec(`start "" "${uri}"`);
}

const psFind = (tracker) =>
  `Get-CimInstance Win32_Process -Filter "Name='RobloxPlayerBeta.exe'" | ` +
  `Where-Object { $_.CommandLine -like '*${tracker}*' }`;

async function findPid(bot) {
  try {
    const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-Command', `(${psFind(bot.tracker)}).ProcessId`]);
    return stdout.trim() || null;
  } catch { return null; }
}

async function stopClient(bot) {
  try {
    await execFileAsync('powershell', ['-NoProfile', '-Command',
      `${psFind(bot.tracker)} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`]);
  } catch { /* ignore */ }
}

// يقرأ لوق الكلاينت الخاص بالبوت (للتفريق إذا انطرد لأن أحد دخل الحساب: reason 273)
function readClientLog(bot) {
  try {
    const dir = path.join(process.env.LOCALAPPDATA, 'Roblox', 'logs');
    if (!bot.logFile) {
      const f = fs.readdirSync(dir)
        .filter((n) => /Player/i.test(n))
        .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).birthtimeMs }))
        .filter((x) => x.t >= bot.launchedAt - 2000)
        .sort((a, b) => a.t - b.t)[0];
      if (f) bot.logFile = path.join(dir, f.n);
    }
    if (!bot.logFile) return '';
    const buf = fs.readFileSync(bot.logFile);
    return buf.subarray(Math.max(0, buf.length - 200000)).toString('utf8');
  } catch { return ''; }
}

/* ---------------- الإشعارات ---------------- */
async function send(client, bot, embed, mention = true) {
  try {
    const ch = await client.channels.fetch(bot.channelId);
    await ch.send({ content: mention ? `<@${bot.ownerId}>` : undefined, embeds: [embed] });
  } catch (e) { console.error('[lineBots] notify failed', e.message); }
}

const serverLabel = (bot) =>
  bot.target.kind === 'job'
    ? `PlaceId: \`${bot.target.placeId}\`\nJobId: \`${bot.target.jobId}\``
    : `PlaceId: \`${bot.target.placeId}\` (سيرفر خاص)`;

async function finish(client, bot, reason) {
  bots.delete(bot.username.toLowerCase());
  await stopClient(bot);
  await send(client, bot, new EmbedBuilder()
    .setColor(0xe74c3c)
    .setTitle('🔴 تم تسجيل خروج من الحساب')
    .addFields(
      { name: 'الحساب', value: bot.username, inline: true },
      { name: 'السبب', value: reason },
    ));
}

/* ---------------- الفحص الدوري ---------------- */
async function tick(client, bot) {
  if (bot.busy || bot.status === 'queued') return;
  bot.busy = true;
  try {
    const p = await getPresence(bot);
    const inGame = p.userPresenceType === 2;

    if (bot.status === 'joining') {
      const sameServer = String(p.placeId) === String(bot.target.placeId) &&
        (!bot.target.jobId || p.gameId === bot.target.jobId);
      if (inGame && sameServer) {
        bot.status = 'waiting';
        bot.jobId = p.gameId;
        bot.joinedAt = Date.now();
        await send(client, bot, new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle('🟢 البوت دخل السيرفر وينتظر')
          .setDescription(`ينتظر لين يدخل أحد على الحساب (حد أقصى ساعة).`)
          .addFields(
            { name: 'الحساب', value: bot.username, inline: true },
            { name: 'رابط السيرفر', value: bot.link.slice(0, 1000) },
            { name: 'السيرفر', value: serverLabel(bot) },
          ));
      } else if (Date.now() - bot.launchedAt > JOIN_TIMEOUT) {
        await stopClient(bot);
        if (bot.attempts >= MAX_ATTEMPTS) {
          await finish(client, bot, `ما كدر يدخل السيرفر بعد ${MAX_ATTEMPTS} محاولات (السيرفر ممتلئ / الرابط منتهي / الجهاز أو البنق ضعيف)`);
        } else {
          await send(client, bot, new EmbedBuilder().setColor(0xf1c40f)
            .setTitle(`🟡 تأخر الدخول — إعادة محاولة ${bot.attempts}/${MAX_ATTEMPTS}`)
            .setDescription(`الحساب: ${bot.username}`), false);
          bot.status = 'queued';
          enqueue(() => startBot(client, bot));
        }
      }
      return;
    }

    // status === 'waiting'
    if (Date.now() - bot.joinedAt >= MAX_WAIT) {
      return finish(client, bot, 'مرت ساعة كاملة وما دخل أحد على الحساب');
    }
    if (/reason: ?273|same account launched/i.test(readClientLog(bot))) {
      return finish(client, bot, 'واحد دخل على الحساب بمكان البوت وهسه يلعب (البوت انطرد)');
    }
    if (inGame && p.gameId !== bot.jobId) {
      return finish(client, bot, 'واحد دخل على الحساب وراح لسيرفر ثاني');
    }
    const pid = await findPid(bot);
    if (!pid && inGame) {
      return finish(client, bot, 'واحد دخل على الحساب بمكان البوت وهسه يلعب');
    }
    if (!pid || !inGame) {
      bot.misses = (bot.misses || 0) + 1;
      if (bot.misses >= 3) return finish(client, bot, 'انقطع الاتصال');
    } else {
      bot.misses = 0;
    }
  } catch (e) {
    console.error('[lineBots] tick error', e.message);
  } finally {
    bot.busy = false;
  }
}

/* ---------------- الأوامر ---------------- */
// أمر واحد بثلاث أوامر فرعية: /line-bot add | list | remove
const lineBot = new SlashCommandBuilder()
  .setName('line-bot').setDescription('إدارة بوتات روبلوكس (لاين)')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addSubcommand((sc) => sc.setName('add').setDescription('إضافة بوت لاين جديد'))
  .addSubcommand((sc) => sc.setName('list').setDescription('عرض البوتات مرتبة من الأقل وقتاً للأعلى'))
  .addSubcommand((sc) => sc.setName('remove').setDescription('إيقاف بوت')
    .addStringOption((o) => o.setName('username').setDescription('يوزر الحساب').setRequired(true)));

const remaining = (b) => (b.status === 'waiting' ? Math.max(0, MAX_WAIT - (Date.now() - b.joinedAt)) : MAX_WAIT);
const fmt = (ms) => `${Math.floor(ms / 60000)}د ${Math.floor((ms % 60000) / 1000)}ث`;

function buildModal() {
  const input = (id, label, style = TextInputStyle.Short, required = true) =>
    new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required));
  return new ModalBuilder().setCustomId('lb_add').setTitle('إضافة بوت لاين').addComponents(
    input('username', 'يوزر الحساب'),
    input('password', 'الباسورد'),
    input('link', 'رابط السيرفر (share / ROqol / خاص)'),
    input('cookie', 'كوكي .ROBLOSECURITY (اختياري)', TextInputStyle.Paragraph, false),
  );
}

let queue = Promise.resolve();
const enqueue = (fn) => { queue = queue.then(fn).catch(() => {}).then(() => sleep(LAUNCH_GAP)); };

// يشغّل بوت واحد ويستنى لين يدخل السيرفر (أو يفشل) قبل ما يبدأ اللي بعده — يريّح الجهاز الضعيف
async function startBot(client, bot) {
  try {
    if (bots.get(bot.username.toLowerCase()) !== bot) return; // انحذف بالأثناء
    bot.status = 'joining';
    await launch(bot);
    const t0 = Date.now();
    while (bots.get(bot.username.toLowerCase()) === bot && bot.status === 'joining'
      && Date.now() - t0 < JOIN_TIMEOUT + 30000) await sleep(3000);
  } catch (e) {
    await finish(client, bot, e.message);
  }
}

// يُستدعى مرة وحدة من index.js داخل client.once('ready')
function init(client) {
  setInterval(() => bots.forEach((b) => tick(client, b)), TICK);
}

async function lineBotAddCmd(interaction) {
  return interaction.showModal(buildModal());
}

async function lineBotListCmd(interaction) {
  const list = [...bots.values()].sort((a, b) => remaining(a) - remaining(b));
  const e = new EmbedBuilder().setColor(0x3498db).setTitle(`🤖 بوتات اللاين (${list.length})`)
    .setDescription(list.length
      ? list.map((b, n) => `**${n + 1}.** \`${b.username}\` — ${b.status === 'waiting' ? '🟢 ينتظر' : b.status === 'queued' ? '⏳ بالطابور' : '🟡 يدخل'} — باقي ${fmt(remaining(b))}`).join('\n')
      : 'ماكو بوتات هسه.');
  return interaction.reply({ embeds: [e] });
}

async function lineBotRemoveCmd(interaction) {
  const b = bots.get(interaction.options.getString('username').toLowerCase());
  if (!b) return interaction.reply({ content: 'ما لقيت هالبوت.', ephemeral: true });
  await finish(interaction.client, b, `تم إيقافه يدوياً بواسطة <@${interaction.user.id}>`);
  return interaction.reply({ content: 'تم ✅', ephemeral: true });
}

// معالج الأمر /line-bot (يوزّع حسب الأمر الفرعي)
async function handleLineBot(interaction) {
  const sub = interaction.options.getSubcommand();
  if (sub === 'add') return lineBotAddCmd(interaction);
  if (sub === 'list') return lineBotListCmd(interaction);
  if (sub === 'remove') return lineBotRemoveCmd(interaction);
}

// نافذة الإضافة (customId يبدأ بـ lb_)
async function handleModal(interaction) {
  if (interaction.customId !== 'lb_add') return;
  await interaction.deferReply({ ephemeral: true });
  const label = interaction.fields.getTextInputValue('username').trim();
  let password = interaction.fields.getTextInputValue('password');
  let cookie = interaction.fields.getTextInputValue('cookie').trim();
  const link = interaction.fields.getTextInputValue('link').trim();
  try {
    if (!cookie) cookie = await loginWithPassword(label, password);
    password = null; // الباسورد ما ينخزن
    const user = await getUser(cookie);
    if (bots.has(user.name.toLowerCase())) throw new Error('هالحساب شغال أصلاً');
    if (bots.size >= MAX_BOTS) throw new Error(`وصلت الحد الأقصى (${MAX_BOTS} بوتات) — الجهاز ما يتحمل أكثر`);
    const target = await resolveTarget(cookie, link);
    const bot = {
      username: user.name, userId: user.id, cookie, link, target,
      ownerId: interaction.user.id, channelId: interaction.channelId, status: 'queued', misses: 0, attempts: 0,
    };
    bots.set(bot.username.toLowerCase(), bot);
    enqueue(() => startBot(interaction.client, bot));
    await interaction.editReply(`تمت إضافة **${bot.username}** وراح يدخل السيرفر، بوصلك إشعار.`);
  } catch (e) {
    await interaction.editReply(`❌ ${e.message}`);
  }
}

module.exports = { lineBot, handleLineBot, handleModal, init };
