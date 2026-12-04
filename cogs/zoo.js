/**
 * 🦁 لعبة الحيوانات — ملف واحد كامل
 * ضعه داخل مجلد cogs باسم zoo.js (ما يتعارض مع ملفاتك).
 *
 * طريقة التشغيل: الملف يصدّر دالة تاخذ الـ client:
 *     require('./cogs/zoo')(client);
 * (إذا عندك loader يحمّل كل ملفات cogs ويمرر لها client، ما تحتاج تضيف شي)
 *
 * المتطلبات: discord.js v14 + تفعيل MessageContent Intent.
 * اختياري للصور: npm i @napi-rs/canvas  (بدونها يشتغل بالنص)
 *
 * متغيرات اختيارية في .env:
 *   ZOO_PREFIX=se          البادئة (الافتراضي se)
 *   ZOO_CARD_LANG=ar|en    لغة النص داخل الصور
 *   ZOO_IMAGES=off         إيقاف الصور (إذا الاستضافة ما فيها خطوط)
 *   ZOO_DATA=المسار        مكان ملف الحفظ
 */
'use strict';
const path = require('path');

// ---- نظام وحدات مصغّر عشان كل شي يكون بملف واحد ----
const __defs = {};
const __cache = {};
const __def = (name, fn) => { __defs[name] = fn; };
function __load(name) {
  if (__cache[name]) return __cache[name].exports;
  const m = { exports: {} };
  __cache[name] = m;
  const dir = name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '';
  const req = spec => (spec.startsWith('.') ? __load(path.posix.join(dir, spec).replace(/\.js$/, '')) : require(spec));
  __defs[name](m, m.exports, req);
  return m.exports;
}

// ========== utils/text.js ==========
__def('utils/text', function (module, exports, require) {
// تطبيع النص العربي عشان البحث يمشي مع أي طريقة كتابة
const norm = s => String(s || '')
  .toLowerCase()
  .replace(/[\u064B-\u065F\u0640]/g, '')
  .replace(/[أإآ]/g, 'ا')
  .replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه')
  .replace(/\s+/g, ' ')
  .trim();

// يحوّل الأرقام العربية (١٢٣) والفارسية إلى أرقام عادية
const asciiDigits = s => String(s || '')
  .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0));

module.exports = { norm, asciiDigits };
});

// ========== utils/animals.js ==========
__def('utils/animals', function (module, exports, require) {
const { norm } = require('./text');

const RARITIES = {
  common:    { name: 'شائع',   emoji: '⚪', weight: 60, sell: 10,   power: 5 },
  uncommon:  { name: 'غير شائع', emoji: '🟢', weight: 25, sell: 25,   power: 12 },
  rare:      { name: 'نادر',   emoji: '🔵', weight: 10, sell: 100,  power: 30 },
  epic:      { name: 'ملحمي',  emoji: '🟣', weight: 4,  sell: 500,  power: 70 },
  legendary: { name: 'أسطوري', emoji: '🟡', weight: 1,  sell: 2500, power: 150 },
};

const ANIMALS = [
  { id: 'rabbit', name: 'أرنب', emoji: '🐰', rarity: 'common' },
  { id: 'mouse', name: 'فأر', emoji: '🐭', rarity: 'common' },
  { id: 'chicken', name: 'دجاجة', emoji: '🐔', rarity: 'common' },
  { id: 'duck', name: 'بطة', emoji: '🦆', rarity: 'common' },
  { id: 'frog', name: 'ضفدع', emoji: '🐸', rarity: 'common' },
  { id: 'snail', name: 'حلزون', emoji: '🐌', rarity: 'common' },

  { id: 'cat', name: 'قطة', emoji: '🐱', rarity: 'uncommon' },
  { id: 'sheep', name: 'خروف', emoji: '🐑', rarity: 'uncommon' },
  { id: 'cow', name: 'بقرة', emoji: '🐮', rarity: 'uncommon' },
  { id: 'horse', name: 'حصان', emoji: '🐴', rarity: 'uncommon' },
  { id: 'monkey', name: 'قرد', emoji: '🐵', rarity: 'uncommon' },
  { id: 'koala', name: 'كوالا', emoji: '🐨', rarity: 'uncommon' },

  { id: 'fox', name: 'ثعلب', emoji: '🦊', rarity: 'rare' },
  { id: 'panda', name: 'باندا', emoji: '🐼', rarity: 'rare' },
  { id: 'wolf', name: 'ذئب', emoji: '🐺', rarity: 'rare' },
  { id: 'owl', name: 'بومة', emoji: '🦉', rarity: 'rare' },
  { id: 'deer', name: 'غزال', emoji: '🦌', rarity: 'rare' },

  { id: 'tiger', name: 'نمر', emoji: '🐯', rarity: 'epic' },
  { id: 'lion', name: 'أسد', emoji: '🦁', rarity: 'epic' },
  { id: 'bear', name: 'دب', emoji: '🐻', rarity: 'epic' },
  { id: 'eagle', name: 'نسر', emoji: '🦅', rarity: 'epic' },
  { id: 'dolphin', name: 'دلفين', emoji: '🐬', rarity: 'epic' },

  { id: 'dragon', name: 'تنين', emoji: '🐉', rarity: 'legendary' },
  { id: 'unicorn', name: 'يونيكورن', emoji: '🦄', rarity: 'legendary' },
  { id: 'whale', name: 'حوت', emoji: '🐋', rarity: 'legendary' },
  { id: 'trex', name: 'ت-ريكس', emoji: '🦖', rarity: 'legendary' },
];

const ANIMAL_MAP = Object.fromEntries(ANIMALS.map(a => [a.id, a]));
const RARITY_ORDER = ['legendary', 'epic', 'rare', 'uncommon', 'common'];

function pickAnimal() {
  const total = Object.values(RARITIES).reduce((s, r) => s + r.weight, 0);
  let roll = Math.random() * total;
  let chosen = 'common';
  for (const [key, r] of Object.entries(RARITIES)) {
    roll -= r.weight;
    if (roll < 0) { chosen = key; break; }
  }
  const pool = ANIMALS.filter(a => a.rarity === chosen);
  return pool[Math.floor(Math.random() * pool.length)];
}

function findAnimal(query) {
  if (!query) return null;
  const q = norm(query);
  const raw = String(query).trim();
  return ANIMALS.find(a => a.id === q || norm(a.name) === q || a.emoji === raw) || null;
}

const RARITY_ALIASES = {
  all: ['all', 'الكل', 'كل'],
  common: ['common', 'شائع', 'عادي'],
  uncommon: ['uncommon', 'غير شائع', 'غيرشائع'],
  rare: ['rare', 'نادر'],
  epic: ['epic', 'ملحمي'],
  legendary: ['legendary', 'اسطوري'],
};

// يرجع all أو مفتاح الندرة، أو null
function parseRarityArg(text) {
  const q = norm(text);
  if (!q) return null;
  for (const [key, list] of Object.entries(RARITY_ALIASES)) {
    if (list.some(x => norm(x) === q)) return key;
  }
  return null;
}

const MAX_STARS = 5;
const starText = n => (n > 0 ? '★'.repeat(n) : '');

module.exports = { parseRarityArg, MAX_STARS, starText, RARITIES, ANIMALS, ANIMAL_MAP, RARITY_ORDER, pickAnimal, findAnimal };
});

// ========== utils/ranks.js ==========
__def('utils/ranks', function (module, exports, require) {
const RANKS = [
  { id: 'bronze',   name: 'Bronze',   ar: 'برونزي', emoji: '🥉', min: 0,    reward: 0,     color: '#cd7f32' },
  { id: 'silver',   name: 'Silver',   ar: 'فضي',    emoji: '🥈', min: 100,  reward: 500,   color: '#9aa5b1' },
  { id: 'gold',     name: 'Gold',     ar: 'ذهبي',   emoji: '🥇', min: 300,  reward: 1500,  color: '#e0a800' },
  { id: 'platinum', name: 'Platinum', ar: 'بلاتيني', emoji: '💠', min: 700,  reward: 4000,  color: '#2bb5a5' },
  { id: 'diamond',  name: 'Diamond',  ar: 'ماسي',   emoji: '💎', min: 1500, reward: 10000, color: '#3b9cff' },
  { id: 'master',   name: 'Master',   ar: 'أسطوري', emoji: '👑', min: 3000, reward: 25000, color: '#e5484d' },
];

function rankIndex(trophies) {
  let idx = 0;
  RANKS.forEach((r, i) => { if (trophies >= r.min) idx = i; });
  return idx;
}

// يغيّر الكؤوس ويعطي مكافأة الرتبة مرة واحدة فقط لكل رتبة
function applyTrophies(user, delta) {
  const before = rankIndex(user.trophies);
  user.trophies = Math.max(0, user.trophies + delta);
  const after = rankIndex(user.trophies);
  let reward = 0;
  if (after > user.rankClaimed) {
    for (let i = user.rankClaimed + 1; i <= after; i++) reward += RANKS[i].reward;
    user.rankClaimed = after;
    user.cash += reward;
  }
  return { before, after, promoted: after > before, reward, rank: RANKS[after] };
}

module.exports = { RANKS, rankIndex, applyTrophies };
});

// ========== utils/battleSim.js ==========
__def('utils/battleSim', function (module, exports, require) {
const { RARITIES, ANIMAL_MAP } = require('./animals');

const STAR_BONUS = 0.4; // كل نجمة = +40% قوة

function makeFighter(id, stars = 0, mult = 1) {
  const a = ANIMAL_MAP[id];
  const p = RARITIES[a.rarity].power * (1 + STAR_BONUS * stars) * mult;
  const maxHp = Math.max(10, Math.round(p * 10));
  return { id, name: a.id, ar: a.name, emoji: a.emoji, rarity: a.rarity, stars, atk: Math.max(1, Math.round(p)), maxHp, hp: maxHp };
}

const alive = t => t.filter(f => f.hp > 0);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

// معركة بالأدوار: كل حيوان حي يضرب عدو عشوائي بنفس الوقت
function simulate(teamA, teamB, maxRounds = 30) {
  let rounds = 0;
  while (rounds < maxRounds && alive(teamA).length && alive(teamB).length) {
    rounds++;
    const hitsOnB = alive(teamA).map(f => [pick(alive(teamB)), Math.round(f.atk * (0.85 + Math.random() * 0.3))]);
    const hitsOnA = alive(teamB).map(f => [pick(alive(teamA)), Math.round(f.atk * (0.85 + Math.random() * 0.3))]);
    for (const [t, d] of hitsOnB) t.hp = Math.max(0, t.hp - d);
    for (const [t, d] of hitsOnA) t.hp = Math.max(0, t.hp - d);
  }
  const a = alive(teamA).length, b = alive(teamB).length;
  let winner;
  if (a && !b) winner = 'A';
  else if (b && !a) winner = 'B';
  else {
    const frac = t => t.reduce((s, f) => s + f.hp, 0) / t.reduce((s, f) => s + f.maxHp, 0);
    const fa = frac(teamA), fb = frac(teamB);
    winner = fa === fb ? (Math.random() < 0.5 ? 'A' : 'B') : (fa > fb ? 'A' : 'B');
  }
  return { winner, rounds };
}

module.exports = { makeFighter, simulate, STAR_BONUS };
});

// ========== utils/database.js ==========
__def('utils/database', function (module, exports, require) {
const fs = require('fs');
const path = require('path');

const FILE = process.env.ZOO_DATA || path.join(__dirname, '..', 'data', 'zoo-data.json');
let data = { users: {} };
let timer = null;

const DEFAULTS = () => ({
  cash: 100,
  trophies: 0,
  rankClaimed: 0,
  stars: {},
  lastDaily: 0,
  streak: 0,
  animals: {},
  team: [],
  wins: 0,
  losses: 0,
  totalHunts: 0,
});

function load() {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  try {
    data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (!data || typeof data.users !== 'object') data = { users: {} };
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error('⚠️ ملف قاعدة البيانات تالف، سيتم حفظ نسخة منه وبدء قاعدة جديدة.');
      try { fs.copyFileSync(FILE, `${FILE}.corrupt-${Date.now()}`); } catch {}
    }
    data = { users: {} };
  }
}

function saveNow() {
  if (timer) { clearTimeout(timer); timer = null; }
  try {
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.error('خطأ أثناء حفظ البيانات:', e.message);
  }
}

function save() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; saveNow(); }, 2000);
}

function getUser(id) {
  if (!data.users[id]) data.users[id] = DEFAULTS();
  const u = data.users[id];
  const d = DEFAULTS();
  for (const k of Object.keys(d)) if (u[k] === undefined) u[k] = d[k];
  return u;
}

function allUsers() { return data.users; }

module.exports = { load, save, saveNow, getUser, allUsers };
});

// ========== utils/helpers.js ==========
__def('utils/helpers', function (module, exports, require) {
const Discord = require('discord.js');
const EmbedBuilder = Discord.EmbedBuilder || Discord.MessageEmbed; // يدعم v14 و v13
const { norm, asciiDigits } = require('./text');

const COIN = '🪙';
const COLOR = 0x5865f2;

const fmt = n => Math.floor(n).toLocaleString('en-US');

function embed(title, description, color = COLOR) {
  return new EmbedBuilder().setTitle(title).setDescription(description).setColor(color);
}

function reply(message, payload) {
  if (typeof payload === 'string') payload = { content: payload };
  return message
    .reply({ ...payload, allowedMentions: { repliedUser: false, parse: [] } })
    .catch(e => console.error('تعذر إرسال الرد:', e.message));
}

// يقبل رقم (عادي أو عربي ١٢٣) أو كلمة الكل / all
function parseAmount(str, max) {
  if (!str) return null;
  const t = norm(str);
  if (t === 'all' || t === 'الكل' || t === 'كل') return max >= 1 ? max : null;
  const clean = asciiDigits(str).replace(/[,،]/g, '');
  if (!/^\d+$/.test(clean)) return null;
  const n = parseInt(clean, 10);
  return n >= 1 && Number.isSafeInteger(n) ? n : null;
}

module.exports = { COIN, COLOR, fmt, embed, reply, parseAmount };
});

// ========== utils/cards.js ==========
__def('utils/cards', function (module, exports, require) {
// بطاقات الصور. إذا مكتبة canvas غير مثبتة، البوت يرجع للنص تلقائياً.
// CARD_LANG=ar (الافتراضي) أو en في ملف .env لتغيير لغة النص داخل الصور.
let C = null;
try {
  if (process.env.ZOO_IMAGES === 'off') throw new Error('الصور مطفية');
  C = require('@napi-rs/canvas');
} catch { C = null; }
const { RARITIES } = require('./animals');

const LANG = (process.env.ZOO_CARD_LANG || 'ar').toLowerCase() === 'en' ? 'en' : 'ar';
const FONT = 'sans-serif';

const S = LANG === 'ar' ? {
  vs: 'ضد',
  wild: 'فريق الوحوش',
  atk: 'هجوم',
  won: (n, r) => `فاز ${n} بعد ${r} جولات!`,
  rankUp: 'ارتقاء رتبة!',
  coins: n => `+${n} عملة`,
  wanted: 'مطلوب',
  deadAlive: 'حياً أو ميتاً',
  reward: 'المكافأة: 1,000,000 عملة',
  wasted: 'مات',
  rip: 'الله يرحمه',
  ripSub: '',
} : {
  vs: 'VS',
  wild: 'Wild team',
  atk: 'ATK',
  won: (n, r) => `${n} won in ${r} rounds!`,
  rankUp: 'RANK UP!',
  coins: n => `+${n} coins`,
  wanted: 'WANTED',
  deadAlive: 'DEAD OR ALIVE',
  reward: 'REWARD: 1,000,000 COINS',
  wasted: 'WASTED',
  rip: 'R.I.P',
  ripSub: 'Rest in peace',
};

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const short = (s, n = 16) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function newCanvas(w, h) {
  const canvas = C.createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.direction = LANG === 'ar' ? 'rtl' : 'ltr';
  return [canvas, ctx];
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawFighter(ctx, f, x, y, w, h) {
  ctx.save();
  if (f.hp <= 0) ctx.globalAlpha = 0.45;
  ctx.fillStyle = '#383a40';
  rr(ctx, x, y, w, h, 12);
  ctx.fill();

  const name = LANG === 'ar' ? f.ar : cap(f.name);
  const rarity = LANG === 'ar' ? RARITIES[f.rarity].name : cap(f.rarity);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = `44px ${FONT}`;
  ctx.fillText(f.emoji, x + 14, y + 58);
  ctx.font = `bold 18px ${FONT}`;
  ctx.fillText(`${name} ${f.stars ? '★'.repeat(f.stars) : ''}`, x + 82, y + 28);

  const bx = x + 82, by = y + 38, bw = w - 100, bh = 18;
  ctx.fillStyle = '#4a1f22';
  rr(ctx, bx, by, bw, bh, 6);
  ctx.fill();
  const ratio = Math.max(0, f.hp / f.maxHp);
  if (ratio > 0) {
    ctx.fillStyle = '#ed4245';
    rr(ctx, bx, by, Math.max(8, bw * ratio), bh, 6);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(`${f.hp}/${f.maxHp}`, bx + bw / 2, by + 13);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#b5bac1';
  ctx.font = `14px ${FONT}`;
  ctx.fillText(`${S.atk} ${f.atk}  -  ${rarity}`, bx, y + 78);
  ctx.restore();
}

function battleCard({ nameA, nameB, teamA, teamB, winnerName, rounds }) {
  const rows = Math.max(teamA.length, teamB.length);
  const W = 760, rowH = 104, top = 76;
  const H = top + rows * rowH + 70;
  const [canvas, ctx] = newCanvas(W, H);

  ctx.fillStyle = '#2b2d31';
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#ffffff';
  ctx.font = `bold 26px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(short(nameA), 24, 44);
  ctx.textAlign = 'right';
  ctx.fillText(short(nameB), W - 24, 44);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#faa61a';
  ctx.fillText(S.vs, W / 2, 44);

  teamA.forEach((f, i) => drawFighter(ctx, f, 20, top + i * rowH, 350, 92));
  teamB.forEach((f, i) => drawFighter(ctx, f, W - 370, top + i * rowH, 350, 92));

  const fy = top + rows * rowH + 8;
  ctx.fillStyle = 'rgba(87,242,135,0.15)';
  rr(ctx, 20, fy, W - 40, 44, 10);
  ctx.fill();
  ctx.fillStyle = '#57f287';
  ctx.font = `bold 22px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText(S.won(short(winnerName, 20), rounds), W / 2, fy + 30);

  return canvas.toBuffer('image/png');
}

function rankUpCard({ name, rank, reward }) {
  const W = 560, H = 190;
  const [canvas, ctx] = newCanvas(W, H);

  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, '#1e1f22');
  g.addColorStop(1, rank.color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'center';
  ctx.font = `96px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(rank.emoji, 100, 125);

  ctx.textAlign = 'left';
  ctx.font = `bold 32px ${FONT}`;
  ctx.fillText(S.rankUp, 190, 58);
  ctx.font = `bold 48px ${FONT}`;
  ctx.fillText(LANG === 'ar' ? rank.ar : rank.name, 190, 112);
  ctx.font = `20px ${FONT}`;
  ctx.fillText(short(name, 24), 190, 142);
  if (reward > 0) {
    ctx.font = `bold 22px ${FONT}`;
    ctx.fillText(S.coins(reward.toLocaleString('en-US')), 190, 172);
  }
  return canvas.toBuffer('image/png');
}

module.exports = { available: () => !!C, lib: () => C, S, LANG, newCanvas, battleCard, rankUpCard };
});

// ========== cogs/economy.js ==========
__def('cogs/economy', function (module, exports, require) {
const { getUser, save, allUsers } = require('../utils/database');
const { norm } = require('../utils/text');
const { COIN, fmt, embed, reply, parseAmount } = require('../utils/helpers');

const DAY = 24 * 60 * 60 * 1000;

const BOARD_TYPES = {
  cash: ['cash', 'فلوس', 'رصيد', 'عملات'],
  trophies: ['trophies', 'كؤوس', 'كاسات', 'رتبه', 'رتب'],
  wins: ['wins', 'فوز', 'انتصارات'],
};

module.exports = {
  name: '💰 العملات',
  commands: [
    {
      name: 'يومي',
      aliases: ['daily', 'd', 'يوميه', 'مكافأة'],
      usage: 'يومي',
      description: 'خذ مكافأتك اليومية (كل ما تتابع أيام تزيد المكافأة)',
      async execute(message) {
        const u = getUser(message.author.id);
        const now = Date.now();
        const left = u.lastDaily + DAY - now;
        if (left > 0) {
          const h = Math.floor(left / 3600000);
          const m = Math.floor((left % 3600000) / 60000);
          return reply(message, `⏳ خذت مكافأتك اليوم، ارجع بعد **${h} ساعة و ${m} دقيقة**`);
        }
        u.streak = now - u.lastDaily <= DAY * 2 ? u.streak + 1 : 1;
        const reward = 200 + Math.min(u.streak - 1, 14) * 25;
        u.cash += reward;
        u.lastDaily = now;
        save();
        return reply(message, {
          embeds: [embed('🎁 المكافأة اليومية', `حصلت على **${fmt(reward)}** ${COIN}\n🔥 أيام متتالية: **${u.streak}**`, 0x57f287)],
        });
      },
    },
    {
      name: 'رصيد',
      aliases: ['cash', 'balance', 'bal', 'money', 'فلوس'],
      usage: 'رصيد [@شخص]',
      description: 'شوف رصيدك أو رصيد شخص ثاني',
      async execute(message) {
        const target = message.mentions.users.first() || message.author;
        if (target.bot) return reply(message, '🤖 البوتات ما عندها رصيد.');
        const u = getUser(target.id);
        return reply(message, `${COIN} رصيد **${target.username}**: **${fmt(u.cash)}**`);
      },
    },
    {
      name: 'حول',
      aliases: ['give', 'pay', 'تحويل'],
      usage: 'حول @شخص <المبلغ>',
      description: 'حوّل عملات لشخص ثاني',
      async execute(message, args, ctx) {
        const target = message.mentions.users.first();
        if (!target || target.bot || target.id === message.author.id) {
          return reply(message, `❌ الاستخدام: \`${ctx.prefix} حول @شخص <المبلغ>\` (لازم تمنشن شخص حقيقي غيرك)`);
        }
        const sender = getUser(message.author.id);
        const amountArg = args.find(a => !a.startsWith('<@'));
        const amount = parseAmount(amountArg, sender.cash);
        if (!amount) return reply(message, '❌ اكتب مبلغ صحيح.');
        if (amount > sender.cash) return reply(message, `❌ رصيدك ما يكفي، معك **${fmt(sender.cash)}** ${COIN}`);
        const receiver = getUser(target.id);
        sender.cash -= amount;
        receiver.cash += amount;
        save();
        return reply(message, `✅ حوّلت **${fmt(amount)}** ${COIN} لـ **${target.username}**`);
      },
    },
    {
      name: 'ترتيب',
      aliases: ['leaderboard', 'lb', 'top', 'المتصدرين'],
      usage: 'ترتيب [فلوس|كؤوس|فوز]',
      description: 'ترتيب أفضل 10 لاعبين',
      async execute(message, args) {
        const q = norm(args[0]);
        const type = Object.keys(BOARD_TYPES).find(k => BOARD_TYPES[k].some(x => norm(x) === q)) || 'cash';
        const titles = { cash: `${COIN} الأغنى`, trophies: '🏆 الأعلى رتبة', wins: '⚔️ الأكثر انتصارات' };
        const rows = Object.entries(allUsers())
          .sort((a, b) => (b[1][type] || 0) - (a[1][type] || 0))
          .slice(0, 10);
        if (!rows.length) return reply(message, 'ما فيه لاعبين للحين.');
        const medals = ['🥇', '🥈', '🥉'];
        const lines = rows.map(([id, u], i) => `${medals[i] || `**${i + 1}.**`} <@${id}> — **${fmt(u[type] || 0)}**`);
        return reply(message, { embeds: [embed(`🏆 ${titles[type]}`, lines.join('\n'))] });
      },
    },
  ],
};
});

// ========== cogs/hunt.js ==========
__def('cogs/hunt', function (module, exports, require) {
const { getUser, save } = require('../utils/database');
const { RARITIES, ANIMAL_MAP, RARITY_ORDER, pickAnimal, starText, parseRarityArg } = require('../utils/animals');
const { COIN, fmt, embed, reply } = require('../utils/helpers');

module.exports = {
  name: '🏹 الصيد',
  commands: [
    {
      name: 'صيد',
      aliases: ['hunt', 'h', 'ص'],
      cooldown: 15,
      usage: 'صيد',
      description: 'صِد حيوانات عشوائية (كل 15 ثانية)',
      async execute(message) {
        const u = getUser(message.author.id);
        let count = 1;
        if (Math.random() < 0.3) count++;
        if (Math.random() < 0.1) count++;

        const caught = [];
        for (let i = 0; i < count; i++) {
          const a = pickAnimal();
          u.animals[a.id] = (u.animals[a.id] || 0) + 1;
          caught.push(a);
        }
        u.totalHunts++;
        save();

        const text = caught.map(a => `${a.emoji} **${a.name}** (${RARITIES[a.rarity].emoji} ${RARITIES[a.rarity].name})`).join('\n');
        return reply(message, `🏹 **${message.author.username}** صاد:\n${text}`);
      },
    },
    {
      name: 'حديقة',
      aliases: ['zoo', 'z', 'ح', 'حيواناتي'],
      usage: 'حديقة [@شخص]',
      description: 'شوف حيواناتك (والنجوم اللي ارتقيت فيها)',
      async execute(message, args, ctx) {
        const target = message.mentions.users.first() || message.author;
        if (target.bot) return reply(message, '🤖 البوتات ما عندها حديقة.');
        const u = getUser(target.id);
        const owned = Object.entries(u.animals).filter(([, n]) => n > 0);
        if (!owned.length) return reply(message, `🌿 حديقة **${target.username}** فاضية، جرّب \`${ctx.prefix} صيد\``);

        const sections = [];
        for (const rarity of RARITY_ORDER) {
          const items = owned
            .filter(([id]) => ANIMAL_MAP[id] && ANIMAL_MAP[id].rarity === rarity)
            .map(([id, n]) => `${ANIMAL_MAP[id].emoji}×${n}${u.stars[id] ? ' ' + starText(u.stars[id]) : ''}`);
          if (items.length) sections.push(`${RARITIES[rarity].emoji} **${RARITIES[rarity].name}**\n${items.join('  ')}`);
        }
        const total = owned.reduce((s, [, n]) => s + n, 0);
        return reply(message, {
          embeds: [embed(`🦁 حديقة ${target.username}`, sections.join('\n\n').slice(0, 4000)).setFooter({ text: `المجموع: ${total} حيوان` })],
        });
      },
    },
    {
      name: 'بيع',
      aliases: ['sell', 'ب'],
      usage: 'بيع <الكل|شائع|غير شائع|نادر|ملحمي|أسطوري>',
      description: 'بِع حيواناتك مقابل عملات (يبقى لك واحد من حيوانات فريقك والمطوّرة)',
      async execute(message, args, ctx) {
        const u = getUser(message.author.id);
        const arg = parseRarityArg(args.join(' '));
        if (!arg) {
          return reply(message, `❌ الاستخدام: \`${ctx.prefix} بيع <الكل|شائع|غير شائع|نادر|ملحمي|أسطوري>\``);
        }
        let earned = 0, sold = 0;
        for (const [id, n] of Object.entries(u.animals)) {
          const a = ANIMAL_MAP[id];
          if (!a || n <= 0) continue;
          if (arg !== 'all' && a.rarity !== arg) continue;
          const keep = u.team.includes(id) || (u.stars[id] || 0) > 0 ? 1 : 0;
          const qty = n - keep;
          if (qty <= 0) continue;
          if (keep === 0) delete u.animals[id]; else u.animals[id] = keep;
          earned += qty * RARITIES[a.rarity].sell;
          sold += qty;
        }
        if (!sold) return reply(message, '🤷 ما عندك شي تبيعه.');
        u.cash += earned;
        save();
        return reply(message, `💸 بعت **${fmt(sold)}** حيوان وحصلت **${fmt(earned)}** ${COIN}`);
      },
    },
  ],
};
});

// ========== cogs/evolve.js ==========
__def('cogs/evolve', function (module, exports, require) {
const { getUser, save } = require('../utils/database');
const { findAnimal, MAX_STARS, starText } = require('../utils/animals');
const { reply } = require('../utils/helpers');

module.exports = {
  name: '⭐ الارتقاء',
  commands: [
    {
      name: 'ارتقاء',
      aliases: ['evolve', 'fuse', 'upgrade', 'ارتق', 'دمج'],
      usage: 'ارتقاء <اسم الحيوان>',
      description: 'ارتقِ بحيوانك بنجمة عن طريق دمج نسخ مكررة منه (+40% قوة لكل نجمة)',
      async execute(message, args, ctx) {
        const u = getUser(message.author.id);
        const a = findAnimal(args.join(' '));
        if (!a) {
          return reply(message,
            '⭐ **الارتقاء:** ادمج نسخ مكررة من نفس الحيوان وخذ نجمة.\n' +
            'النجمة الأولى تستهلك 2 نسخ، الثانية 3، الثالثة 4، وهكذا (الحد الأقصى 5 نجوم). ودايم يبقى لك نسخة وحدة.\n' +
            `مثال: \`${ctx.prefix} ارتقاء ثعلب\``);
        }
        const stars = u.stars[a.id] || 0;
        const have = u.animals[a.id] || 0;
        if (stars >= MAX_STARS) return reply(message, `🌟 ${a.emoji} **${a.name}** وصل لأعلى مستوى (${starText(stars)})`);
        const cost = stars + 2;
        if (have < cost + 1) {
          return reply(message, `❌ تحتاج **${cost + 1}** نسخ من ${a.emoji} **${a.name}** (تنصرف ${cost} ويبقى لك واحد). معك **${have}**.`);
        }
        u.animals[a.id] = have - cost;
        u.stars[a.id] = stars + 1;
        save();
        return reply(message, `✨ ارتقى ${a.emoji} **${a.name}** إلى ${starText(stars + 1)} (+40% قوة)`);
      },
    },
  ],
};
});

// ========== cogs/battle.js ==========
__def('cogs/battle', function (module, exports, require) {
const { getUser, save } = require('../utils/database');
const { RARITIES, ANIMAL_MAP, findAnimal, pickAnimal, starText } = require('../utils/animals');
const { RANKS, rankIndex, applyTrophies } = require('../utils/ranks');
const { makeFighter, simulate } = require('../utils/battleSim');
const cards = require('../utils/cards');
const { norm } = require('../utils/text');
const { COIN, fmt, embed, reply } = require('../utils/helpers');

const SUB = {
  add: ['add', 'اضف', 'اضافه', 'ضيف', 'زد'],
  remove: ['remove', 'شيل', 'ازاله', 'احذف', 'حذف'],
  clear: ['clear', 'تفريغ', 'فرغ', 'مسح'],
};
const subOf = w => Object.keys(SUB).find(k => SUB[k].some(x => norm(x) === norm(w))) || '';

const MAX_TEAM = 3;

function cleanTeam(u) {
  u.team = u.team.filter(id => ANIMAL_MAP[id] && (u.animals[id] || 0) > 0);
  return u.team;
}

const rankMult = u => 1 + rankIndex(u.trophies) * 0.05;
const playerFighters = u => cleanTeam(u).map(id => makeFighter(id, u.stars[id] || 0, rankMult(u)));

function wildFighters(u, n) {
  const idx = rankIndex(u.trophies);
  const diff = (0.8 + Math.random() * 0.5) * (1 + idx * 0.05);
  const stars = Math.min(5, Math.floor(idx / 2));
  return Array.from({ length: n }, () => makeFighter(pickAnimal().id, stars, diff));
}

const lines = fs => fs.map(f => `${f.emoji} ${f.hp}/${f.maxHp} ❤️`).join('  ');

async function sendRankUp(message, name, res) {
  if (!res.promoted) return;
  if (cards.available()) {
    try {
      const buf = cards.rankUpCard({ name, rank: res.rank, reward: res.reward });
      return reply(message, { files: [{ attachment: buf, name: 'rankup.png' }] });
    } catch (e) { console.error('rankUpCard:', e.message); }
  }
  return reply(message, `🎉 **${name}** ارتقى لرتبة ${res.rank.emoji} **${res.rank.ar}**` + (res.reward ? ` +${fmt(res.reward)} ${COIN}` : ''));
}

async function sendBattle(message, { nameA, nameB, teamA, teamB, winnerName, rounds, summary, color }) {
  if (cards.available()) {
    try {
      const buf = cards.battleCard({ nameA, nameB, teamA, teamB, winnerName, rounds });
      return reply(message, {
        embeds: [embed('⚔️ معركة', summary, color).setImage('attachment://battle.png')],
        files: [{ attachment: buf, name: 'battle.png' }],
      });
    } catch (e) { console.error('battleCard:', e.message); }
  }
  return reply(message, {
    embeds: [embed('⚔️ معركة',
      `**${nameA}**: ${lines(teamA)}\n**${nameB}**: ${lines(teamB)}\n\n🏆 الفائز: **${winnerName}** بعد ${rounds} جولة\n${summary}`, color)],
  });
}

module.exports = {
  name: '⚔️ المعارك',
  commands: [
    {
      name: 'فريق',
      aliases: ['team', 't', 'ف'],
      usage: 'فريق [اضف|شيل|تفريغ] [اسم الحيوان]',
      description: 'شوف فريقك أو عدّله (لين 3 حيوانات)',
      async execute(message, args, ctx) {
        const u = getUser(message.author.id);
        const sub = subOf(args[0]);

        if (sub === 'add') {
          const a = findAnimal(args.slice(1).join(' '));
          if (!a) return reply(message, `❌ ما لقيت هذا الحيوان. مثال: \`${ctx.prefix} فريق اضف ثعلب\``);
          if (!u.animals[a.id]) return reply(message, `❌ ما تملك ${a.emoji} ${a.name}.`);
          if (cleanTeam(u).includes(a.id)) return reply(message, '⚠️ هذا الحيوان موجود بالفريق من قبل.');
          if (u.team.length >= MAX_TEAM) return reply(message, `❌ الفريق مليان (${MAX_TEAM}). شيل واحد أول بـ \`${ctx.prefix} فريق شيل\``);
          u.team.push(a.id);
          save();
          return reply(message, `✅ انضم ${a.emoji} **${a.name}** للفريق.`);
        }
        if (sub === 'remove') {
          const a = findAnimal(args.slice(1).join(' '));
          if (!a || !u.team.includes(a.id)) return reply(message, '❌ هذا الحيوان مب بالفريق.');
          u.team = u.team.filter(id => id !== a.id);
          save();
          return reply(message, `✅ شلت ${a.emoji} من الفريق.`);
        }
        if (sub === 'clear') {
          u.team = [];
          save();
          return reply(message, '✅ فضّيت الفريق.');
        }

        const fs = playerFighters(u);
        const desc = fs.map(f => `${f.emoji} **${f.ar}** ${starText(f.stars)} — ⚔️ ${f.atk} ❤️ ${f.maxHp}`).join('\n') ||
          `الفريق فاضي. استخدم \`${ctx.prefix} فريق اضف <حيوان>\``;
        return reply(message, { embeds: [embed(`🛡️ فريق ${message.author.username}`, desc)] });
      },
    },
    {
      name: 'معركة',
      aliases: ['battle', 'b', 'م', 'قتال'],
      cooldown: 20,
      usage: 'معركة [@شخص]',
      description: 'قاتل فريق وحوش أو تحدَّ لاعب ثاني (النتيجة تطلع بصورة)',
      async execute(message, args, ctx) {
        const me = getUser(message.author.id);
        if (!cleanTeam(me).length) {
          return reply(message, `❌ فريقك فاضي! صِد حيوانات بـ \`${ctx.prefix} صيد\` وبعدين \`${ctx.prefix} فريق اضف <حيوان>\``);
        }
        const opp = message.mentions.users.first();
        const myName = message.author.username;

        // ---------- لاعب ضد لاعب ----------
        if (opp) {
          if (opp.bot || opp.id === message.author.id) return reply(message, '❌ اختر لاعب حقيقي غيرك.');
          const other = getUser(opp.id);
          if (!cleanTeam(other).length) return reply(message, `❌ **${opp.username}** ما عنده فريق.`);

          const teamA = playerFighters(me), teamB = playerFighters(other);
          const { winner, rounds } = simulate(teamA, teamB);
          const [winU, loseU, winName] = winner === 'A' ? [me, other, myName] : [other, me, opp.username];
          const reward = 60 + Math.floor(Math.random() * 60) + rankIndex(winU.trophies) * 20;
          winU.cash += reward; winU.wins++; loseU.losses++;
          const res = applyTrophies(winU, 25);
          applyTrophies(loseU, -10);
          save();

          await sendBattle(message, {
            nameA: myName, nameB: opp.username, teamA, teamB, winnerName: winName, rounds,
            summary: `🏆 **${winName}** فاز! +${fmt(reward)} ${COIN} و +25 كأس`,
            color: winner === 'A' ? 0x57f287 : 0xed4245,
          });
          return sendRankUp(message, winName, res);
        }

        // ---------- ضد وحوش ----------
        const teamA = playerFighters(me);
        const teamB = wildFighters(me, teamA.length);
        const { winner, rounds } = simulate(teamA, teamB);
        const win = winner === 'A';
        let summary, res = { promoted: false };
        if (win) {
          const reward = 40 + Math.floor(Math.random() * 60) + rankIndex(me.trophies) * 20;
          me.cash += reward; me.wins++;
          res = applyTrophies(me, 20);
          summary = `🏆 فزت! +${fmt(reward)} ${COIN} و +20 كأس`;
        } else {
          me.losses++;
          applyTrophies(me, -8);
          summary = `💀 خسرت... -8 كأس. ارتقِ بحيواناتك بـ \`${ctx.prefix} ارتقاء\` وجرّب مرة ثانية!`;
        }
        save();
        await sendBattle(message, {
          nameA: myName, nameB: cards.S.wild, teamA, teamB, winnerName: win ? myName : cards.S.wild, rounds, summary,
          color: win ? 0x57f287 : 0xed4245,
        });
        return sendRankUp(message, myName, res);
      },
    },
    {
      name: 'ملف',
      aliases: ['profile', 'p', 'بروفايل', 'ملفي'],
      usage: 'ملف [@شخص]',
      description: 'شوف ملفك الشخصي (الرتبة والكؤوس والإحصائيات)',
      async execute(message) {
        const target = message.mentions.users.first() || message.author;
        if (target.bot) return reply(message, '🤖 البوتات ما عندها ملف.');
        const u = getUser(target.id);
        const idx = rankIndex(u.trophies);
        const r = RANKS[idx], nx = RANKS[idx + 1];
        const team = cleanTeam(u).map(id => `${ANIMAL_MAP[id].emoji}${starText(u.stars[id] || 0)}`).join(' ') || '—';
        return reply(message, {
          embeds: [embed(`📇 ${target.username}`,
            `${r.emoji} الرتبة: **${r.ar}** — ${fmt(u.trophies)} 🏆` + (nx ? ` (باقي ${nx.min - u.trophies} كأس للرتبة اللي بعدها)` : '') + '\n' +
            `${COIN} الرصيد: **${fmt(u.cash)}**\n` +
            `⚔️ فوز: **${u.wins}** | خسارة: **${u.losses}**\n` +
            `🏹 عدد الصيدات: **${u.totalHunts}**\n` +
            `🛡️ الفريق: ${team}`)],
        });
      },
    },
  ],
};
});

// ========== cogs/memes.js ==========
__def('cogs/memes', function (module, exports, require) {
// أوامر الميمات: self <اسم الميم> @البوت
const { lib, S, newCanvas } = require('../utils/cards');
const { reply } = require('../utils/helpers');

const FONT = 'sans-serif';
const NO_CANVAS = '❌ ميزة الصور مب مفعلة. نفّذ `npm install @napi-rs/canvas` وبعدها شغّل البوت من جديد.';

async function fetchImage(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return lib().loadImage(Buffer.from(await res.arrayBuffer()));
}

async function pickImage(message) {
  const att = message.attachments && message.attachments.find(a => a.contentType && a.contentType.startsWith('image/'));
  if (att) return fetchImage(att.url);
  const target = message.mentions.users.find(u => !u.bot) || message.author;
  return fetchImage(target.displayAvatarURL({ extension: 'png', format: 'png', size: 512, forceStatic: true, dynamic: false }));
}

const make = (w, h) => newCanvas(w, h);

function gray(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const g = Math.round(p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114);
    p[i] = p[i + 1] = p[i + 2] = g;
  }
  ctx.putImageData(d, 0, 0);
}

function wrap(ctx, text, maxW) {
  const words = text.split(/\s+/).filter(Boolean);
  const out = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; } else line = test;
  }
  if (line) out.push(line);
  return out;
}

const T = {
  wanted(img) {
    const [c, ctx] = make(500, 700);
    ctx.fillStyle = '#d8b878'; ctx.fillRect(0, 0, 500, 700);
    ctx.strokeStyle = '#5b3a1a'; ctx.lineWidth = 8; ctx.strokeRect(14, 14, 472, 672);
    ctx.fillStyle = '#3b2412'; ctx.textAlign = 'center';
    ctx.font = `bold 92px ${FONT}`; ctx.fillText(S.wanted, 250, 120);
    ctx.drawImage(img, 60, 160, 380, 380);
    ctx.fillStyle = 'rgba(120,80,30,0.35)'; ctx.fillRect(60, 160, 380, 380);
    ctx.strokeStyle = '#3b2412'; ctx.lineWidth = 6; ctx.strokeRect(60, 160, 380, 380);
    ctx.fillStyle = '#3b2412';
    ctx.font = `bold 40px ${FONT}`; ctx.fillText(S.deadAlive, 250, 598);
    ctx.font = `bold 26px ${FONT}`; ctx.fillText(S.reward, 250, 648);
    return c;
  },
  jail(img) {
    const [c, ctx] = make(512, 512);
    ctx.drawImage(img, 0, 0, 512, 512);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, 0, 512, 512);
    for (let x = 36; x < 512; x += 76) {
      ctx.fillStyle = '#3a3a3a'; ctx.fillRect(x, 0, 16, 512);
      ctx.fillStyle = '#8a8a8a'; ctx.fillRect(x, 0, 4, 512);
    }
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(0, 0, 512, 24); ctx.fillRect(0, 488, 512, 24);
    return c;
  },
  wasted(img) {
    const [c, ctx] = make(512, 512);
    ctx.drawImage(img, 0, 0, 512, 512);
    gray(ctx, 512, 512);
    ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(0, 196, 512, 120);
    ctx.fillStyle = '#c8102e'; ctx.textAlign = 'center';
    ctx.font = `bold 88px ${FONT}`; ctx.fillText(S.wasted, 256, 284);
    return c;
  },
  rip(img) {
    const [c, ctx] = make(500, 600);
    const g = ctx.createLinearGradient(0, 0, 0, 600);
    g.addColorStop(0, '#4a5568'); g.addColorStop(1, '#1a202c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 500, 600);
    ctx.fillStyle = '#2d3b2d'; ctx.fillRect(0, 520, 500, 80);
    ctx.beginPath();
    ctx.moveTo(100, 540); ctx.lineTo(100, 200); ctx.arc(250, 200, 150, Math.PI, 0); ctx.lineTo(400, 540); ctx.closePath();
    ctx.fillStyle = '#9aa0a6'; ctx.fill();
    ctx.strokeStyle = '#555555'; ctx.lineWidth = 6; ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.arc(250, 230, 80, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(img, 170, 150, 160, 160);
    ctx.restore();
    ctx.fillStyle = '#2d3748'; ctx.textAlign = 'center';
    ctx.font = `bold 56px ${FONT}`; ctx.fillText(S.rip, 250, 380);
    if (S.ripSub) { ctx.font = `24px ${FONT}`; ctx.fillText(S.ripSub, 250, 430); }
    return c;
  },
  caption(img, text) {
    const parts = text.split('|').map(s => s.trim());
    const topText = parts[0] || '';
    const bottomText = parts[1] || '';
    const scale = Math.min(1, 600 / img.width);
    const W = Math.max(200, Math.round(img.width * scale));
    const H = Math.max(200, Math.round(img.height * scale));
    const [c, ctx] = make(W, H);
    ctx.drawImage(img, 0, 0, W, H);
    const fs = Math.round(W / 10);
    ctx.font = `bold ${fs}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(3, fs / 7); ctx.lineJoin = 'round';
    const draw = (t, fromTop) => {
      const ls = wrap(ctx, t.toUpperCase(), W - 20);
      ls.forEach((l, i) => {
        const y = fromTop ? fs + 6 + i * fs * 1.05 : H - 14 - (ls.length - 1 - i) * fs * 1.05;
        ctx.strokeText(l, W / 2, y);
        ctx.fillText(l, W / 2, y);
      });
    };
    if (topText) draw(topText, true);
    if (bottomText) draw(bottomText, false);
    return c;
  },
};

const defs = [
  ['مطلوب', 'wanted', 'ملصق مطلوب بصورتك'],
  ['سجن', 'jail', 'يسجنك ورا القضبان'],
  ['ميت', 'wasted', 'ختم "مات" على صورتك'],
  ['قبر', 'rip', 'شاهد قبر بصورتك'],
  ['تعليق', 'caption', 'اكتب نص فوق وتحت الصورة. مثال: self تعليق فوق | تحت @البوت'],
];

module.exports = {
  name: '🖼️ ميمات',
  prefix: 'self',
  commands: defs.map(([name, key, description]) => ({
    name,
    aliases: [key],
    cooldown: 5,
    usage: key === 'caption' ? `self ${name} النص العلوي | النص السفلي @البوت` : `self ${name} @البوت`,
    description,
    async execute(message, args) {
      if (!lib()) return reply(message, NO_CANVAS);
      let text = '';
      if (key === 'caption') {
        text = args.filter(a => !/^<@!?\d+>$/.test(a)).join(' ').trim();
        if (!text) return reply(message, '❌ اكتب النص: `self تعليق النص العلوي | النص السفلي @البوت`');
      }
      try {
        if (message.channel.sendTyping) await message.channel.sendTyping().catch(() => {});
        const img = await pickImage(message);
        const canvas = T[key](img, text);
        return reply(message, { files: [{ attachment: canvas.toBuffer('image/png'), name: `${key}.png` }] });
      } catch (e) {
        console.error(`meme ${key}:`, e.message);
        return reply(message, '⚠️ ما قدرت أسوي الميم، جرّب صورة ثانية.');
      }
    },
  })),
};
});

// ========== cogs/info.js ==========
__def('cogs/info', function (module, exports, require) {
const { embed, reply } = require('../utils/helpers');

const pre = (cog, ctx) => (cog.prefix === 'self' ? '' : ctx.prefix + ' ');

module.exports = {
  name: '📚 معلومات',
  commands: [
    {
      name: 'شرح',
      aliases: ['guide', 'play', 'كيف', 'طريقة', 'العب', 'طريقه'],
      usage: 'شرح',
      description: 'شرح طريقة اللعب خطوة خطوة',
      async execute(message, args, ctx) {
        const p = ctx.prefix;
        const e = embed('📖 طريقة اللعب',
          'تصيد حيوانات، تجمعها، تبني فريق وتقاتل فيه، وتكسب عملات وكؤوس وترتفع رتبتك. تعال نبدأ 👇')
          .addFields(
            { name: '1️⃣ الصيد 🏹', value:
              `اكتب \`${p} صيد\` وكل 15 ثانية تصيد 1 إلى 3 حيوانات عشوائية.\n` +
              'لكل حيوان ندرة: ⚪ شائع، 🟢 غير شائع، 🔵 نادر، 🟣 ملحمي، 🟡 أسطوري. كل ما زادت الندرة زادت القوة وقلّ ظهوره.' },
            { name: '2️⃣ الفريق 🛡️', value:
              `اختر لين 3 حيوانات من اللي تملكهم: \`${p} فريق اضف ثعلب\`\n` +
              `تشوف فريقك بـ \`${p} فريق\` وتشيل حيوان بـ \`${p} فريق شيل ثعلب\`.` },
            { name: '3️⃣ المعارك ⚔️', value:
              `\`${p} معركة\` تقاتل فريق وحوش، أو \`${p} معركة @شخص\` تتحدى صاحبك.\n` +
              'المعركة بالأدوار: كل حيوان يضرب عدو عشوائي لين يموت فريق كامل، والنتيجة تطلع بصورة. إذا فزت تاخذ عملات وكؤوس.' },
            { name: '4️⃣ الارتقاء ⭐', value:
              `\`${p} ارتقاء ثعلب\` يدمج نسخ مكررة من نفس الحيوان ويعطيه نجمة (+40% قوة) لين 5 نجوم.\n` +
              'النجمة الأولى تاخذ 2 نسخ، الثانية 3، الثالثة 4... ودايم يبقى لك نسخة وحدة.' },
            { name: '5️⃣ الرتب 🏆', value:
              'الكؤوس ترفع رتبتك: 🥉 برونزي ← 🥈 فضي (100) ← 🥇 ذهبي (300) ← 💠 بلاتيني (700) ← 💎 ماسي (1500) ← 👑 أسطوري (3000).\n' +
              'كل رتبة جديدة تعطيك مكافأة عملات مرة وحدة وتزيد قوة فريقك 5%. إذا خسرت تنقص كؤوسك شوي.' },
            { name: '6️⃣ العملات 💰', value:
              `\`${p} يومي\` مكافأة كل 24 ساعة (تزيد لو تابعت أيام).\n` +
              `\`${p} بيع الكل\` تبيع حيواناتك (يبقى لك واحد من حيوانات الفريق والمطوّرة).\n` +
              `\`${p} رصيد\` و \`${p} حول @شخص 100\` و \`${p} ترتيب\`.` },
            { name: '7️⃣ الميمات 🖼️', value:
              'اكتب `self مطلوب @البوت` (لازم تنتهي الرسالة بمنشن البوت). الميمات: مطلوب، سجن، ميت، قبر، تعليق.\n' +
              'تستخدم صورتك، أو صورة أول شخص تمنشنه، أو صورة ترفقها مع الرسالة.' },
            { name: '💡 نصيحة', value:
              `ابدأ بـ \`${p} صيد\` كذا مرتين، ضيف حيواناتك للفريق، وبعدها \`${p} معركة\`.\n` +
              `القائمة الكاملة للاختصارات: \`${p} اختصارات\`` },
          );
        return reply(message, { embeds: [e] });
      },
    },
    {
      name: 'اختصارات',
      aliases: ['shortcuts', 'aliases', 'الاختصارات', 'اختصار'],
      usage: 'اختصارات',
      description: 'القائمة الكاملة لكل الأوامر واختصاراتها',
      async execute(message, args, ctx) {
        const e = embed('⌨️ كل الأوامر واختصاراتها',
          `البادئة: \`${ctx.prefix}\` ولازم مسافة بعدها. مثال: \`${ctx.prefix} صيد\`\nالميمات تبدأ بـ \`self\` وتنتهي بمنشن البوت.`);
        for (const cog of ctx.cogs) {
          const icon = cog.name.split(' ')[0];
          for (const c of cog.commands) {
            const al = (c.aliases || []).map(a => `\`${a}\``).join(' ، ');
            e.addFields({
              name: `${icon} ${pre(cog, ctx)}${c.name}`,
              value: `${c.description}\n↳ الاختصارات: ${al || 'ما فيه'}\n↳ الاستخدام: \`${pre(cog, ctx)}${c.usage || c.name}\``.slice(0, 1024),
            });
          }
        }
        e.addFields({
          name: '🔤 كلمات تستخدمها داخل الأوامر',
          value:
            '**بيع:** الكل، شائع، غير شائع، نادر، ملحمي، أسطوري\n' +
            '**فريق:** اضف، شيل، تفريغ\n' +
            '**ترتيب:** فلوس، كؤوس، فوز\n' +
            '**المبالغ:** تقبل أرقام عربي (١٢٣) أو كلمة الكل\n' +
            '**الحيوانات:** بالعربي (ثعلب) أو بالإنجليزي (fox) أو بالإيموجي',
        });
        return reply(message, { embeds: [e] });
      },
    },
    {
      name: 'مساعدة',
      aliases: ['help', 'commands', 'اوامر', 'الاوامر', 'أوامر'],
      usage: 'مساعدة',
      description: 'قائمة الأوامر باختصار',
      async execute(message, args, ctx) {
        const e = embed('🆘 مساعدة', `البادئة: \`${ctx.prefix}\` — مثال: \`${ctx.prefix} صيد\`\nلشرح طريقة اللعب اكتب \`${ctx.prefix} شرح\``);
        for (const cog of ctx.cogs) {
          e.addFields({
            name: cog.name,
            value: cog.commands.map(c => `\`${pre(cog, ctx)}${c.usage || c.name}\`\n${c.description}`).join('\n').slice(0, 1024),
          });
        }
        return reply(message, { embeds: [e] });
      },
    },
    {
      name: 'بنق',
      aliases: ['ping', 'سرعة'],
      usage: 'بنق',
      description: 'سرعة استجابة البوت',
      async execute(message, args, ctx) {
        return reply(message, `🏓 بونق! **${Math.round(ctx.client.ws.ping)}ms**`);
      },
    },
  ],
};
});

// ========== التشغيل (يستبدل index.js) ==========
const PREFIX = (process.env.ZOO_PREFIX || 'se').toLowerCase();
const SELF = 'self';
const COG_NAMES = ['cogs/economy', 'cogs/hunt', 'cogs/evolve', 'cogs/battle', 'cogs/memes', 'cogs/info'];

function init(...args) {
  const client = args.find(a => a && typeof a.on === 'function' && a.ws);
  if (!client) throw new Error('zoo.js: ما لقيت client. استدعِ الملف هكذا: require("./cogs/zoo")(client)');
  if (client.__zooLoaded) return;
  client.__zooLoaded = true;

  const db = __load('utils/database');
  const { reply } = __load('utils/helpers');
  db.load();
  process.on('exit', () => db.saveNow());

  const cogs = [];
  const maps = { main: new Map(), self: new Map() };
  for (const n of COG_NAMES) {
    try {
      const cog = __load(n);
      cogs.push(cog);
      const map = cog.prefix === SELF ? maps.self : maps.main;
      for (const cmd of cog.commands) {
        map.set(cmd.name, cmd);
        (cmd.aliases || []).forEach(a => map.set(a, cmd));
      }
    } catch (e) {
      console.error(`[zoo] فشل تحميل ${n}:`, e);
    }
  }

  const cooldowns = new Map();
  const ctx = { client, cogs, prefix: PREFIX };

  client.on('messageCreate', async message => {
    try {
      if (message.author.bot || !message.guild) return;
      const content = message.content.trim();
      const lower = content.toLowerCase();

      let map, rest, isSelf = false;
      // لازم مسافة بعد البادئة، عشان كلمات مثل "set" ما تشغّل أوامر بالغلط
      const hasPrefix = p => lower.startsWith(p) && /\s/.test(content.charAt(p.length));
      if (hasPrefix(SELF)) { map = maps.self; rest = content.slice(SELF.length); isSelf = true; }
      else if (hasPrefix(PREFIX)) { map = maps.main; rest = content.slice(PREFIX.length); }
      else return;

      let a = rest.trim().split(/\s+/);
      const name = (a.shift() || '').toLowerCase();
      const cmd = map.get(name);
      if (!cmd) return;

      if (isSelf) {
        const id = client.user.id;
        if (!new RegExp(`<@!?${id}>\\s*$`).test(content)) {
          return reply(message, `❌ لازم تنهي الرسالة بمنشن البوت. مثال: \`self ${cmd.name} <@${id}>\``);
        }
        a = a.filter(x => !new RegExp(`^<@!?${id}>$`).test(x));
      }

      if (cmd.cooldown) {
        const key = `${message.author.id}:${cmd.name}`;
        const now = Date.now();
        const until = cooldowns.get(key) || 0;
        if (now < until) {
          return reply(message, `⏳ انتظر **${Math.ceil((until - now) / 1000)} ثانية** قبل ما تستخدم \`${cmd.name}\` مرة ثانية.`);
        }
        cooldowns.set(key, now + cmd.cooldown * 1000);
        setTimeout(() => cooldowns.delete(key), cmd.cooldown * 1000);
      }

      await cmd.execute(message, a, ctx);
    } catch (e) {
      console.error('[zoo] خطأ أثناء تنفيذ أمر:', e);
      reply(message, '⚠️ صار خطأ غير متوقع، جرّب مرة ثانية.');
    }
  });

  console.log(`[zoo] لعبة الحيوانات شغالة — البادئة: ${PREFIX}`);
}

module.exports = init;
module.exports.default = init;
module.exports.init = init;
