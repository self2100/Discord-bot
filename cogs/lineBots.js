// cogs/lineBots.js — discord.js v14 + Node 18+ (التشغيل الفعلي للكلاينت يحتاج Windows)
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const fs = require('fs');
const path = require('path');
const { exec, execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

const STORE_FILE = path.join(__dirname, 'storedBots.json'); // ملف حفظ الحسابات

const JOIN_TIMEOUT = 5 * 60 * 1000;   // مهلة كل محاولة دخول
const MAX_ATTEMPTS = 3;               // عدد محاولات الدخول لكل بوت
const MAX_BOTS = Number(process.env.LINEBOTS_MAX) || 5;
const TICK = 20 * 1000;               // فحص كل 20 ثانية
const LAUNCH_GAP = 10 * 1000;         // فاصل بين تشغيل كل بوت واللي بعده

const bots = new Map();               // البوتات الشغالة حالياً في الذاكرة (username.toLowerCase() -> bot)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- دوال التخزين (JSON) ---------------- */
function loadStore() {
  try {
    if (!fs.existsSync(STORE_FILE)) return {};
    return JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveStore(data) {
  fs.writeFileSync(STORE_FILE, JSON.stringify(data, null, 2), 'utf8');
}

// يضمن وجود رقم تسلسلي (id: 1, 2, 3...) لكل حساب مخزن حتى لو أضفت حسابات قديمة قبل التحديث
function getOrderedAccounts(store) {
  const entries = Object.entries(store);
  let maxId = 0;
  for (const [, acc] of entries) {
    if (typeof acc.id === 'number' && acc.id > maxId) maxId = acc.id;
  }
  let changed = false;
  for (const [key, acc] of entries) {
    if (typeof acc.id !== 'number') {
      maxId += 1;
      acc.id = maxId;
      store[key] = acc;
      changed = true;
    }
  }
  if (changed) saveStore(store);
  return Object.values(store).sort((a, b) => a.id - b.id);
}

// يبحث عن الحساب سواء بالرقم (1، 2...) أو باليوزر
function findStoredAccount(store, idOrName) {
  const accounts = getOrderedAccounts(store);
  const input = String(idOrName).trim();
  if (/^\d+$/.test(input)) {
    const num = Number(input);
    return accounts.find((a) => a.id === num) || null;
  }
  return store[input.toLowerCase()] || null;
}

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

async function loginWithPassword(username, password) {
  const res = await rbx('', 'https://auth.roblox.com/v2/login', {
    method: 'POST', body: { ctype: 'Username', cvalue: username, password },
  });
  const j = await res.json().catch(() => ({}));
  if (j.twoStepVerificationData) throw new Error('الحساب عليه تحقق بخطوتين');
  if (!res.ok) {
    if (res.headers.get('rblx-challenge-type') || j.errors?.[0]?.code === 0)
      throw new Error('روبلوكس طلب كابتشا لهذا الدخول.');
    if (j.errors?.[0]?.code === 1) throw new Error('اليوزر أو الباسورد غلط');
    throw new Error(`فشل تسجيل الدخول: ${j.errors?.[0]?.message || res.status}`);
  }
  const c = (res.headers.getSetCookie?.() || []).find((x) => x.startsWith('.ROBLOSECURITY='));
  if (!c) throw new Error('تم الدخول بس ما رجع كوكي الجلسة');
  return c.split(';')[0].slice('.ROBLOSECURITY='.length);
}

async function resolveTarget(cookie, link) {
  const u = new URL(link.trim());
  const q = u.searchParams;
  if (u.pathname.startsWith('/share')) {
    const r = await rbx(cookie, 'https://apis.roblox.com/sharelinks/v1/resolve-link', {
      method: 'POST',
      body: { linkId: q.get('code'), linkType: q.get('type') },
    });
    const j = await r.json();
    console.log('[lineBots] resolve-link:', JSON.stringify(j));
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
      { name: 'رقم البوت', value: `#${bot.id}`, inline: true },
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
          .setTitle(`🟢 البوت #${bot.id} دخل السيرفر`)
          .setDescription(`البوت بيبقى داخل السيرفر لين تطلعه بأمر \`!leave_bot ${bot.id}\` أو يدخل أحد على الحساب.`)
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
            .setDescription(`البوت: #${bot.id} (${bot.username})`), false);
          bot.status = 'queued';
          enqueue(() => startBot(client, bot));
        }
      }
      return;
    }

    // status === 'waiting'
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

let queue = Promise.resolve();
const enqueue = (fn) => { queue = queue.then(fn).catch(() => {}).then(() => sleep(LAUNCH_GAP)); };

async function startBot(client, bot) {
  try {
    if (bots.get(bot.username.toLowerCase()) !== bot) return;
    bot.status = 'joining';
    await launch(bot);
    const t0 = Date.now();
    while (bots.get(bot.username.toLowerCase()) === bot && bot.status === 'joining'
      && Date.now() - t0 < JOIN_TIMEOUT + 30000) await sleep(3000);
  } catch (e) {
    await finish(client, bot, e.message);
  }
}

const uptime = (b) => (b.status === 'waiting' ? Date.now() - b.joinedAt : 0);
const fmt = (ms) => {
  const hrs = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  return hrs > 0 ? `${hrs}س ${mins}د` : `${mins}د ${secs}ث`;
};

/* ---------------- معالج أوامر الرسائل (!) ---------------- */
async function handleMessage(message) {
  if (message.author.bot || !message.guild) return;
  const content = message.content.trim();
  if (!content.startsWith('!')) return;

  if (!message.member.permissions.has(PermissionFlagsBits.ManageGuild)) return;

  const args = content.split(/\s+/);
  const cmd = args.shift().toLowerCase();

  // 1) !store_bot — يتواصل معك بالخاص خطوة بخطوة ويعطي البوت رقم تلقائي (1، 2، 3...)
  if (cmd === '!store_bot') {
    const filter = (m) => m.author.id === message.author.id;
    let dm;
    try {
      dm = await message.author.createDM();
      await dm.send('👋 أرسل **يوزر الحساب (Username):**\n*(اكتب `إلغاء` إذا تبي توقف)*');
    } catch {
      return message.reply('❌ ما قدرت أراسلك بالخاص! تأكد إنك فاتح استقبال الرسائل الخاصة (DMs) من السيرفر.');
    }

    await message.reply('📩 شيك الخاص (DM) عشان نكمل تخزين الحساب.');

    try {
      // الخطوة 1: استقبال اليوزر
      const userCollected = await dm.awaitMessages({ filter, max: 1, time: 120000, errors: ['time'] });
      const username = userCollected.first().content.trim();
      if (username === 'إلغاء' || username.toLowerCase() === 'cancel') {
        return dm.send('✅ تم الإلغاء.');
      }

      // الخطوة 2: استقبال الباسورد
      await dm.send(`تمام، الحين أرسل **الباسورد (Password)** للحساب \`${username}\`:`);
      const passCollected = await dm.awaitMessages({ filter, max: 1, time: 120000, errors: ['time'] });
      const password = passCollected.first().content.trim();
      if (password === 'إلغاء' || password.toLowerCase() === 'cancel') {
        return dm.send('✅ تم الإلغاء.');
      }

      const statusMsg = await dm.send('⏳ جاري التحقق من الحساب وحفظه...');
      let cookie;
      try {
        cookie = await loginWithPassword(username, password);
      } catch (loginErr) {
        if (loginErr.message.includes('كابتشا')) {
          await statusMsg.edit('⚠️ روبلوكس طلب كابتشا. أرسل كوكي `.ROBLOSECURITY` يدوياً الحين (أو اكتب `إلغاء`):');
          const cookieCollected = await dm.awaitMessages({ filter, max: 1, time: 180000, errors: ['time'] });
          const manualCookie = cookieCollected.first().content.trim();
          if (manualCookie === 'إلغاء' || manualCookie.toLowerCase() === 'cancel') {
            return dm.send('✅ تم الإلغاء.');
          }
          cookie = manualCookie;
        } else {
          return statusMsg.edit(`❌ ${loginErr.message}`);
        }
      }

      const user = await getUser(cookie);
      const store = loadStore();
      const accounts = getOrderedAccounts(store);
      const key = user.name.toLowerCase();

      // إذا الحساب مخزن مسبقاً يحتفظ بنفس رقمه، وإلا ياخذ الرقم الجديد (آخر رقم + 1)
      const botId = store[key]?.id ?? (accounts.length ? accounts[accounts.length - 1].id + 1 : 1);

      store[key] = {
        id: botId,
        username: user.name,
        userId: user.id,
        password,
        cookie,
      };
      saveStore(store);

      return dm.send(
        `✅ تم تخزين الحساب **${user.name}** برقم **${botId}**!\n` +
        `عشان تدخله أي سيرفر اكتب:\n` +
        `\`!join_bot ${botId} <رابط_السيرفر>\`\n` +
        `وعشان تطلعه اكتب:\n` +
        `\`!leave_bot ${botId}\``
      );
    } catch (e) {
      if (e instanceof Map || e?.size === 0) {
        return dm.send('⏰ انتهى الوقت! اكتب `!store_bot` في السيرفر من جديد.');
      }
      return dm.send(`❌ صار خطأ: ${e.message}`);
    }
  }

  // 2) !join_bot <رقم_البوت_أو_اليوزر> <رابط_السيرفر>
  if (cmd === '!join_bot') {
    const targetId = args[0];
    const link = args[1];

    if (!targetId || !link) {
      return message.reply('❌ الاستخدام الصحيح:\n`!join_bot <رقم_البوت> <رابط_السيرفر>`\nمثال: `!join_bot 1 https://...`');
    }

    const store = loadStore();
    const saved = findStoredAccount(store, targetId);

    if (!saved) {
      return message.reply(`❌ ما لقيت بوت برقم أو يوزر \`${targetId}\`! شيك القائمة بأمر \`!list_bots\`.`);
    }

    const key = saved.username.toLowerCase();
    if (bots.has(key)) {
      return message.reply(`⚠️ البوت **#${saved.id} (${saved.username})** شغال أصلاً.`);
    }
    if (bots.size >= MAX_BOTS) {
      return message.reply(`⚠️ وصلت الحد الأقصى (${MAX_BOTS} بوتات) — الجهاز ما يتحمل أكثر.`);
    }

    const msg = await message.reply(`⏳ جاري تجهيز البوت **#${saved.id} (${saved.username})** للدخول...`);
    try {
      let cookie = saved.cookie;
      try {
        await getUser(cookie);
      } catch {
        if (!saved.password) throw new Error('الكوكي منتهي وما فيه باسورد محفوظ لتجديده.');
        cookie = await loginWithPassword(saved.username, saved.password);
        saved.cookie = cookie;
        store[key] = saved;
        saveStore(store);
      }

      const target = await resolveTarget(cookie, link);
      const bot = {
        id: saved.id,
        username: saved.username,
        userId: saved.userId,
        cookie,
        link,
        target,
        ownerId: message.author.id,
        channelId: message.channel.id,
        status: 'queued',
        misses: 0,
        attempts: 0,
      };
      bots.set(key, bot);
      enqueue(() => startBot(message.client, bot));
      return msg.edit(`✅ تمت إضافة البوت **#${bot.id} (${bot.username})** بالطابور وراح يدخل السيرفر، بوصلك إشعار.`);
    } catch (e) {
      return msg.edit(`❌ خطأ: ${e.message}`);
    }
  }

  // 3) !leave_bot <رقم_البوت_أو_اليوزر>
  if (cmd === '!leave_bot') {
    const targetId = args[0];
    if (!targetId) return message.reply('❌ اكتب رقم البوت أو يوزره: `!leave_bot 1`');

    const store = loadStore();
    const saved = findStoredAccount(store, targetId);
    const b = saved ? bots.get(saved.username.toLowerCase()) : bots.get(targetId.toLowerCase());

    if (!b) return message.reply(`❌ ما لقيت بوت شغال برقم أو يوزر \`${targetId}\`.`);

    await finish(message.client, b, `تم إخراجه يدوياً بواسطة <@${message.author.id}>`);
    return message.reply(`✅ تم إخراج البوت **#${b.id} (${b.username})** من السيرفر.`);
  }

  // 4) !list_bots
  if (cmd === '!list_bots') {
    const store = loadStore();
    const accounts = getOrderedAccounts(store);
    const savedText = accounts.length
      ? accounts.map((s) => `**${s.id}.** \`${s.username}\``).join('\n')
      : 'ماكو حسابات مخزّنة.';

    const active = [...bots.values()].sort((a, b) => uptime(b) - uptime(a));
    const activeText = active.length
      ? active.map((b) => `**#${b.id}** \`${b.username}\` — ${b.status === 'waiting' ? `🟢 داخل منذ ${fmt(uptime(b))}` : b.status === 'queued' ? '⏳ بالطابور' : '🟡 يدخل'}`).join('\n')
      : 'ماكو بوتات شغالة هسه.';

    const e = new EmbedBuilder()
      .setColor(0x3498db)
      .setTitle('🤖 إدارة بوتات اللاين')
      .addFields(
        { name: `💾 الحسابات المخزّنة (${accounts.length})`, value: savedText },
        { name: `🟢 الشغالة حالياً (${active.length})`, value: activeText },
      );
    return message.reply({ embeds: [e] });
  }
}

/* ---------------- التشغيل ---------------- */
function init(client) {
  setInterval(() => bots.forEach((b) => tick(client, b)), TICK);
  client.on('messageCreate', (msg) => handleMessage(msg));
}

module.exports = { init, handleMessage };
