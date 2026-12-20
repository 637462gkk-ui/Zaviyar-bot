'use strict';
// ============================================================
//  PART 1 — Islamic + Daily Utilities + Games
//  Koi API key nahi chahiye. Sab free public APIs ya offline logic.
// ============================================================
const axios  = require('axios');
const crypto = require('crypto');
const jstore = require('../../utils/jsonStore');
const FT     = require('../../utils/fancyText');

const http = axios.create({ timeout: 20000, headers: { 'User-Agent': 'Mozilla/5.0 (ZaviyarBot)' } });
const getJ = async (url, params) => (await http.get(url, { params })).data;
const rnd  = (n) => crypto.randomInt(n);
const pickOne = (arr) => arr[rnd(arr.length)];
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

const DEFAULT_CITY = process.env.DEFAULT_CITY || 'Karachi, Pakistan';

// ─── PROFESSIONAL FORMAT ─────────────────────────────────────
const FOOT = FT.brandFooter('\n');
const TITLES = {
  quran: '📖 QURAN', ayah: '📖 AYAH', translation: '📖 TRANSLATION', surah: '🕋 SURAH', hadith: '📚 HADITH', dua: '🤲 DUA', tasbih: '📿 TASBIH',
  setcity: '📍 CITY', prayer: '🕌 NAMAZ', qibla: '🧭 QIBLA', ramadan: '🌙 RAMADAN', islamicdate: '📅 ISLAMI TAREEKH', asma: '🌟 ASMA-UL-HUSNA', kalma: '☝️ KALMA',
  weather: '🌤️ WEATHER', time: '🕒 TIME', date: '📅 DATE', currency: '💱 CURRENCY', crypto: '🪙 CRYPTO', calc: '🧮 CALCULATOR', dict: '📘 DICTIONARY',
  wiki: '📖 WIKIPEDIA', news: '📰 NEWS', shorturl: '🔗 SHORT URL', password: '🔐 PASSWORD', ipinfo: '🌐 IP INFO', unit: '📏 UNIT CONVERTER',
  joke: '😂 JOKE', riddle: '🧩 PAHELI', truth: '🫣 TRUTH', dare: '😈 DARE', '8ball': '🎱 MAGIC 8-BALL', pick: '🎯 PICK', flip: '🪙 COIN FLIP', dice: '🎲 DICE',
  rps: '✊ ROCK PAPER SCISSORS', quiz: '🧠 QUIZ', mathgame: '➕ MATH GAME', wordgame: '🔤 WORD GAME', guess: '🔢 GUESS', ans: '🎮 JAWAB',
  score: '🏅 SCORE', leaderboard: '🏆 LEADERBOARD', apicheck: '🩺 API CHECK',
};
const BRANDED = new Set(['quran', 'ayah', 'translation', 'surah', 'hadith', 'dua', 'prayer', 'qibla', 'ramadan', 'islamicdate', 'asma', 'kalma',
  'weather', 'currency', 'crypto', 'dict', 'wiki', 'news', 'shorturl', 'ipinfo', 'leaderboard', 'apicheck']);
const SERVICE = {
  quran: 'Quran service', ayah: 'Quran service', translation: 'Quran service', surah: 'Quran service', hadith: 'Hadith service', prayer: 'Namaz auqat service',
  qibla: 'Qibla service', asma: 'Asma-ul-Husna service', weather: 'Mausam service', currency: 'Currency service', crypto: 'Crypto price service',
  dict: 'Dictionary service', wiki: 'Wikipedia', news: 'Khabron ki service', shorturl: 'Link shortener', ipinfo: 'IP info service', qr: 'QR service',
  joke: 'Joke service', meme: 'Meme service', quiz: 'Quiz service',
};
function decorate(cmd, t, prefix) {
  const s = String(t);
  if (/^(❌|⚠️)/.test(s)) return ['ans', 'guess', 'rps'].includes(cmd) ? s : s + `\n\n💡 Tamam commands: ${prefix}menu`;
  const title = TITLES[cmd];
  if (!title) return s;
  return `╭━━〔 ${FT.boldify(title.toUpperCase())} 〕━━⬣\n\n${s}\n\n╰━━━━━━━━━━━━━━⬣` + (BRANDED.has(cmd) ? FOOT : '');
}

function quotedText(m) {
  try {
    const ci = Object.values(m || {}).find((v) => v && typeof v === 'object' && v.contextInfo)?.contextInfo;
    const q = ci && ci.quotedMessage;
    return (q && (q.conversation || q.extendedTextMessage?.text || q.imageMessage?.caption || q.videoMessage?.caption)) || '';
  } catch (_) { return ''; }
}

// ─── cooldown (spam se bachao) ───────────────────────────────
const _cool = new Map();
function onCooldown(key, ms = 2000) {
  const now = Date.now(); const last = _cool.get(key) || 0;
  if (now - last < ms) return true;
  _cool.set(key, now);
  if (_cool.size > 2000) _cool.clear();
  return false;
}

// ═════════════════════════════════════════════════════════════
//  OFFLINE HELPERS (calculator, units, time, hijri)
// ═════════════════════════════════════════════════════════════
function safeCalc(exprRaw) {
  let s = String(exprRaw).toLowerCase().replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/')
    .replace(/(\d)\s*x\s*(\d)/g, '$1*$2');
  s = s.replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*(\d+(?:\.\d+)?)/g, '($1/100*$2)');
  const tokens = s.match(/\d+\.?\d*|\.\d+|[a-z]+|[-+*/^%()]/g);
  if (!tokens || tokens.join('').length < s.replace(/\s/g, '').length) throw new Error('bad');
  let i = 0;
  const peek = () => tokens[i], next = () => tokens[i++];
  const fns = { sqrt: Math.sqrt, abs: Math.abs, sin: (x) => Math.sin(x * Math.PI / 180), cos: (x) => Math.cos(x * Math.PI / 180),
    tan: (x) => Math.tan(x * Math.PI / 180), log: Math.log10, ln: Math.log, round: Math.round, floor: Math.floor, ceil: Math.ceil };
  function primary() {
    const t = next();
    if (t === undefined) throw new Error('bad');
    if (/^\d|^\./.test(t)) return parseFloat(t);
    if (t === '(') { const v = expr(); if (next() !== ')') throw new Error('bad'); return v; }
    if (t === '-') return -power();
    if (t === '+') return power();
    if (t === 'pi') return Math.PI;
    if (t === 'e') return Math.E;
    if (fns[t]) { if (next() !== '(') throw new Error('bad'); const v = expr(); if (next() !== ')') throw new Error('bad'); return fns[t](v); }
    throw new Error('bad');
  }
  function power() { const b = primary(); if (peek() === '^') { next(); return Math.pow(b, power()); } return b; }
  function term() { let v = power(); while (['*', '/', '%'].includes(peek())) { const o = next(); const r = power(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; }
  function expr() { let v = term(); while (['+', '-'].includes(peek())) { const o = next(); const r = term(); v = o === '+' ? v + r : v - r; } return v; }
  const out = expr();
  if (i < tokens.length) throw new Error('bad');
  if (!Number.isFinite(out)) throw new Error('bad');
  return out;
}

const UNITS = {
  length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, inch: 0.0254, in: 0.0254, ft: 0.3048, foot: 0.3048, yard: 0.9144, yd: 0.9144, mile: 1609.344, mi: 1609.344 },
  weight: { g: 0.001, kg: 1, lb: 0.45359237, oz: 0.028349523, ton: 1000, seer: 0.933105, maund: 37.3242, tola: 0.0116638 },
  volume: { ml: 0.001, l: 1, litre: 1, liter: 1, gallon: 3.78541, cup: 0.236588 },
  speed:  { kmh: 1, kph: 1, mph: 1.609344, ms: 3.6 },
  area:   { sqm: 1, sqft: 0.092903, sqyd: 0.836127, marla: 25.2929, kanal: 505.857, acre: 4046.86, hectare: 10000 },
};
function convertUnit(val, from, to) {
  from = from.toLowerCase(); to = to.toLowerCase();
  const T = { c: 'c', celsius: 'c', f: 'f', fahrenheit: 'f', k: 'k', kelvin: 'k' };
  if (T[from] && T[to]) {
    const f = T[from], t = T[to];
    const c = f === 'c' ? val : f === 'f' ? (val - 32) * 5 / 9 : val - 273.15;
    return t === 'c' ? c : t === 'f' ? c * 9 / 5 + 32 : c + 273.15;
  }
  for (const cat of Object.values(UNITS)) {
    if (cat[from] !== undefined && cat[to] !== undefined) return val * cat[from] / cat[to];
  }
  return null;
}

const ZONES = { karachi: 'Asia/Karachi', lahore: 'Asia/Karachi', islamabad: 'Asia/Karachi', pakistan: 'Asia/Karachi', makkah: 'Asia/Riyadh', mecca: 'Asia/Riyadh',
  madina: 'Asia/Riyadh', riyadh: 'Asia/Riyadh', jeddah: 'Asia/Riyadh', dubai: 'Asia/Dubai', doha: 'Asia/Qatar', london: 'Europe/London', paris: 'Europe/Paris',
  berlin: 'Europe/Berlin', istanbul: 'Europe/Istanbul', moscow: 'Europe/Moscow', cairo: 'Africa/Cairo', delhi: 'Asia/Kolkata', mumbai: 'Asia/Kolkata',
  dhaka: 'Asia/Dhaka', kabul: 'Asia/Kabul', tehran: 'Asia/Tehran', beijing: 'Asia/Shanghai', shanghai: 'Asia/Shanghai', tokyo: 'Asia/Tokyo',
  singapore: 'Asia/Singapore', kualalumpur: 'Asia/Kuala_Lumpur', sydney: 'Australia/Sydney', newyork: 'America/New_York', washington: 'America/New_York',
  chicago: 'America/Chicago', losangeles: 'America/Los_Angeles', toronto: 'America/Toronto' };
function resolveZone(q) {
  const k = String(q || '').toLowerCase().replace(/[^a-z/_]/g, '');
  if (!k) return 'Asia/Karachi';
  if (ZONES[k]) return ZONES[k];
  if (k.includes('/')) { try { new Intl.DateTimeFormat('en', { timeZone: q.trim() }); return q.trim(); } catch (_) { return null; } }
  return null;
}
function fmtInZone(zone, date = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(date);
}
function hijriParts(date = new Date()) {
  const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Asia/Karachi' });
  const p = Object.fromEntries(f.formatToParts(date).filter((x) => x.type !== 'literal').map((x) => [x.type, x.value]));
  const name = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { month: 'long', timeZone: 'Asia/Karachi' }).format(date);
  return { day: parseInt(p.day, 10), month: parseInt(p.month, 10), year: parseInt(String(p.year).replace(/\D/g, ''), 10), monthName: name };
}
function daysToRamadan() {
  const now = new Date();
  const today = hijriParts(now);
  if (today.month === 9) return { inRamadan: true, day: today.day, today };
  for (let d = 1; d <= 400; d++) {
    const dt = new Date(now.getTime() + d * 86400000);
    const h = hijriParts(dt);
    if (h.month === 9 && h.day === 1) return { inRamadan: false, days: d, date: dt, today };
  }
  return null;
}
function qiblaBearing(lat, lon) {
  const toR = (x) => x * Math.PI / 180, K = { lat: 21.4225, lon: 39.8262 };
  const dLon = toR(K.lon - lon);
  const y = Math.sin(dLon) * Math.cos(toR(K.lat));
  const x = Math.cos(toR(lat)) * Math.sin(toR(K.lat)) - Math.sin(toR(lat)) * Math.cos(toR(K.lat)) * Math.cos(dLon);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
const compass = (deg) => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(deg / 22.5) % 16];

// ═════════════════════════════════════════════════════════════
//  LOCAL CONTENT
// ═════════════════════════════════════════════════════════════
const DUAS = {
  sone:    { t: 'Sone se pehle', ar: 'بِاسْمِكَ اللَّهُمَّ أَمُوتُ وَأَحْيَا', ur: 'Aye Allah! Tere hi naam se marta hoon aur jeeta hoon.' },
  uthna:   { t: 'Neend se uthne ke baad', ar: 'الْحَمْدُ لِلَّهِ الَّذِي أَحْيَانَا بَعْدَ مَا أَمَاتَنَا وَإِلَيْهِ النُّشُورُ', ur: 'Sab tareef Allah ke liye jis ne hamein marne (sone) ke baad zinda kiya, aur usi ki taraf lautna hai.' },
  khana:   { t: 'Khana khane ke baad', ar: 'الْحَمْدُ لِلَّهِ الَّذِي أَطْعَمَنِي هَذَا وَرَزَقَنِيهِ مِنْ غَيْرِ حَوْلٍ مِنِّي وَلَا قُوَّةٍ', ur: 'Sab tareef Allah ki jis ne mujhe ye khilaya aur bina meri taqat aur koshish ke ata kiya.' },
  ghar:    { t: 'Ghar se nikalte waqt', ar: 'بِسْمِ اللَّهِ تَوَكَّلْتُ عَلَى اللَّهِ وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ', ur: 'Allah ke naam se, maine Allah par bharosa kiya; gunah se bachne aur nekī karne ki taqat Allah hi se hai.' },
  safar:   { t: 'Safar / sawari par (Quran 43:13-14)', ar: 'سُبْحَانَ الَّذِي سَخَّرَ لَنَا هَذَا وَمَا كُنَّا لَهُ مُقْرِنِينَ وَإِنَّا إِلَى رَبِّنَا لَمُنقَلِبُونَ', ur: 'Paak hai wo jis ne is (sawari) ko hamare qabu mein kiya, warna hum ise qabu nahi kar sakte the, aur hum apne Rab ki taraf lautne wale hain.' },
  ilm:     { t: 'Ilm mein izafa (Quran 20:114)', ar: 'رَبِّ زِدْنِي عِلْمًا', ur: 'Aye mere Rab! Mere ilm mein izafa farma.' },
  walidain:{ t: 'Walidain ke liye (Quran 17:24)', ar: 'رَبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا', ur: 'Aye mere Rab! In dono par reham farma jaise inhon ne bachpan mein meri parwarish ki.' },
  dunya:   { t: 'Dunya aur akhirat ki bhalai (Quran 2:201)', ar: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ', ur: 'Aye hamare Rab! Hamein dunya mein bhi bhalai de, akhirat mein bhi bhalai de, aur hamein aag ke azaab se bacha.' },
};
const RIDDLES = [
  ['Woh kya hai jisse jitna nikalo utna bara hota jata hai?', 'khadda'],
  ['Mere paas shehar hain par makan nahi, pahaar hain par darakht nahi, paani hai par machhli nahi. Main kya hoon?', 'naqsha'],
  ['Woh kya hai jo hamesha aane wala hai magar kabhi aaj nahi aata?', 'kal'],
  ['Woh kaunsi cheez hai jo toot-ne ke baad hi istemal hoti hai?', 'anda'],
  ['Woh kya hai jiske daant hain magar kaat nahi sakta?', 'kanghi'],
  ['Jitne zyada tum le jaoge, utne zyada peeche chhorte jaoge. Woh kya hai?', 'qadam'],
  ['Woh kya hai jo din raat chalti hai magar kahin nahi pahunchti?', 'ghari'],
  ['Woh kya hai jo gilaa hone par bhi sukhati hai?', 'tauliya'],
];
const TRUTHS = [
  'Aaj tak ka sabse bara jhoot kya bola hai?', 'Phone mein sabse zyada kis ko message karte ho?', 'Bachpan ki sabse sharmnaak yaad kya hai?',
  'Kaunsi aadat tum chhorna chahte ho?', 'Agar ek din ke liye invisible ho jao to pehle kya karoge?', 'Sabse ajeeb khana jo tum ne kabhi khaya?',
  'Kis ka message aane par foran reply karte ho?', 'Kaunsi cheez tum ne churai ya chhupai hai jo ab bata sakte ho?', 'Zindagi ka sabse acha din kaunsa tha?',
  'Kaunsa kaam tum sab ke saamne karne se darte ho?',
];
const DARES = [
  'Group mein apni sabse purani photo bhejo.', 'Agle 3 messages sirf shayari mein likho.', 'Kisi ek dost ko "tum bohat acche ho" ka voice note bhejo.',
  'Apna sabse bura gaana ka naam bataao aur 10 second gunguna kar voice note bhejo.', 'Agle 5 minute sirf emoji mein baat karo.',
  'Apne phone ki gallery se 4th picture bhejo (agar theek ho).', 'Group ke kisi ek member ki tareef 3 lines mein likho.',
  'Ek lateefa sunao jo sab ko hansa de.', 'Apni sab se pasandida cheez ki tareef 30 second mein voice note mein karo.',
];
const JOKES = [
  'Teacher: Tum late kyun aaye?\nStudent: Sir, sign board par likha tha "School ahead, go slow".',
  'Biwi: Mujhe lagta hai tum mujhse pyaar nahi karte.\nShohar: Phir ye 3 ghante se shopping bag kaun utha raha hai?',
  'Doctor: Aap ko aaram ki zaroorat hai.\nMareez: Doctor sahab, wo to meri Sunday ko bhi nahi milta, aap prescription mein likh dein.',
  'Pappu: Papa, mujhe computer chahiye.\nPapa: Pehle apni "memory" to improve karo, phir computer ki baat karna.',
  'Dost 1: Tumhari net speed kitni hai?\nDost 2: Itni ke loading circle bhi thak ke so jata hai.',
  'Bacha: Ammi, main bara ho kar WiFi banunga.\nAmmi: Kyun beta?\nBacha: Kyunke sab mujh se connect hona chahte hain.',
];
const BALL = ['Haan, bilkul! ✅', 'Mere khayal se haan 👍', 'Shayad... 🤔', 'Abhi saaf nahi, dobara pooch 🔮', 'Na ji na ❌', 'Mushkil hai 😬', 'Dil kehta hai haan ❤️', 'Bilkul nahi 🚫', 'Tawakkul karo, phir dekhte hain 🤲'];
const WORDS = ['whatsapp', 'pakistan', 'computer', 'internet', 'football', 'mobile', 'keyboard', 'battery', 'charger', 'camera', 'message', 'server', 'cricket', 'library', 'network'];

// ═════════════════════════════════════════════════════════════
//  GAME STATE
// ═════════════════════════════════════════════════════════════
const games = new Map(); // chat -> {kind, answer, display, exp}
const scores = () => jstore.load('scores', {});
function addScore(chat, id, name, pts = 1) {
  const s = scores(); s[chat] = s[chat] || {};
  const row = s[chat][id] || { name: name || 'Player', pts: 0 };
  row.pts += pts; if (name) row.name = name; s[chat][id] = row;
  jstore.save('scores');
  return row.pts;
}

// ═════════════════════════════════════════════════════════════
//  COMMAND TABLE
// ═════════════════════════════════════════════════════════════
const ALIASES = {
  quran: 'quran', ayah: 'ayah', surah: 'surah', translation: 'translation', hadith: 'hadith', dua: 'dua', tasbih: 'tasbih',
  prayer: 'prayer', namaz: 'prayer', salah: 'prayer', qibla: 'qibla', ramadan: 'ramadan', islamicdate: 'islamicdate', hijri: 'islamicdate',
  asmaulhusna: 'asma', asma: 'asma', kalma: 'kalma', kalima: 'kalma', setcity: 'setcity',
  weather: 'weather', time: 'time', timezone: 'time', date: 'date', currency: 'currency', crypto: 'crypto', calculate: 'calc', calc: 'calc',
  dictionary: 'dict', dict: 'dict', wiki: 'wiki', news: 'news', shorturl: 'shorturl', password: 'password', ipinfo: 'ipinfo', unit: 'unit', qr: 'qr',
  joke: 'joke', meme: 'meme', riddle: 'riddle', truth: 'truth', dare: 'dare', quiz: 'quiz', trivia: 'quiz', guess: 'guess', numbergame: 'guess',
  rps: 'rps', flip: 'flip', dice: 'dice', mathgame: 'mathgame', wordgame: 'wordgame', ans: 'ans', answer: 'ans', score: 'score', leaderboard: 'leaderboard',
  '8ball': '8ball', pick: 'pick', apicheck: 'apicheck', fancy: 'fancy',
};
const COMMANDS = new Set(Object.keys(ALIASES));

async function cityOf(c) {
  const cities = jstore.load('cities', {});
  return c.text || cities[c.senderIds[0]] || DEFAULT_CITY;
}

async function handle(cmdRaw, c) {
  const cmd = ALIASES[cmdRaw];
  if (!cmd) return false;
  const { sock, msg, from, text, react, prefix } = c;
  const reply = (t) => c.reply(decorate(cmd, t, prefix));
  const uid  = c.senderIds?.[0] || from;
  const name = msg.pushName || 'Player';
  const usage = (u) => reply(`❌ Usage: ${prefix}${u}`);

  if (onCooldown(uid + ':' + cmd, 1500)) return true;

  try {
    switch (cmd) {
      // ══════════ ISLAMIC ══════════
      case 'quran': case 'ayah': case 'translation': {
        let ref = text.split(/\s+/)[0] || '';
        const lang = (text.split(/\s+/)[1] || '').toLowerCase();
        if (cmdRaw === 'ayah' && !ref) ref = `${1 + rnd(6236)}`;
        if (/^\d{1,3}$/.test(ref) && cmd === 'quran') { c.text = ref; return handle('surah', c); }
        if (!ref) return usage('quran 2:255   (surah:ayah)');
        if (!/^\d{1,6}(:\d{1,3})?$/.test(ref)) return usage('quran 2:255');
        const eds = lang === 'en' ? 'quran-uthmani,en.sahih' : lang === 'both' ? 'quran-uthmani,ur.jalandhry,en.sahih' : 'quran-uthmani,ur.jalandhry';
        const d = await getJ(`https://api.alquran.cloud/v1/ayah/${ref}/editions/${eds}`);
        const arr = d?.data; if (!Array.isArray(arr) || !arr.length) return reply('❌ Ayat nahi mili. Format: 2:255');
        const a = arr[0];
        let out = `📖 *${a.surah.englishName}* (${a.surah.name}) — ${a.surah.number}:${a.numberInSurah}\n\n${a.text}\n`;
        for (const e of arr.slice(1)) out += `\n${e.edition.language === 'ur' ? '🇵🇰 Urdu' : '🇬🇧 English'}:\n${e.text}\n`;
        return reply(out.trim());
      }
      case 'surah': {
        if (!text) return usage('surah 36   ya   surah yasin');
        let n = parseInt(text, 10);
        const list = (await getJ('https://api.alquran.cloud/v1/surah'))?.data || [];
        let s;
        if (n >= 1 && n <= 114) s = list.find((x) => x.number === n);
        else { const k = text.toLowerCase().replace(/[^a-z]/g, ''); s = list.find((x) => x.englishName.toLowerCase().replace(/[^a-z]/g, '').includes(k)); }
        if (!s) return reply('❌ Surah nahi mili. Number (1-114) ya english naam likho.');
        return reply(`🕋 *Surah ${s.englishName}* (${s.name})\n\n🔢 Number: ${s.number}\n📜 Ayaat: ${s.numberOfAyahs}\n📍 Nazil hui: ${s.revelationType === 'Meccan' ? 'Makki' : 'Madani'}\n💬 Matlab: ${s.englishNameTranslation}\n\nPadhne ke liye: ${prefix}quran ${s.number}:1`);
      }
      case 'hadith': {
        const ed = (text || '').toLowerCase() === 'en' ? 'eng-bukhari' : 'urd-bukhari';
        const n = 1 + rnd(7000);
        let h;
        for (const e of [ed, 'eng-bukhari']) {
          try { h = (await getJ(`https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/${e}/${n}.json`))?.hadiths?.[0]; if (h?.text) break; } catch (_) { /* next */ }
        }
        if (!h?.text) return reply('❌ Hadith abhi nahi mili, thori der baad try karo.');
        return reply(`📚 *Sahih al-Bukhari* #${h.hadithnumber || n}\n\n${clip(h.text.trim(), 1500)}\n\n_Hawale ki tasdeeq ke liye kitab dekh lein._`);
      }
      case 'dua': {
        const k = (text || '').toLowerCase();
        if (k === 'list') return reply('🤲 Topics:\n' + Object.keys(DUAS).map((x) => `• ${prefix}dua ${x}`).join('\n'));
        const key = DUAS[k] ? k : pickOne(Object.keys(DUAS));
        const d = DUAS[key];
        return reply(`🤲 *${d.t}*\n\n${d.ar}\n\n📝 ${d.ur}\n\n_Aur duaon ke liye: ${prefix}dua list. Alfaaz kisi aalim se ek baar tasdeeq kar lein._`);
      }
      case 'tasbih': {
        const t = jstore.load('tasbih', {});
        if ((text || '').toLowerCase() === 'reset') { t[uid] = 0; jstore.save('tasbih'); return reply('🔄 Tasbih zero ho gayi.'); }
        const add = Math.min(Math.max(parseInt(text, 10) || 1, 1), 1000);
        t[uid] = (t[uid] || 0) + add; jstore.save('tasbih');
        const n = t[uid];
        const mark = n % 100 === 0 ? '\n🎉 100 poore! MashaAllah' : n % 33 === 0 ? '\n✨ 33 poore, SubhanAllah' : '';
        return reply(`📿 Tasbih: *${n}*${mark}\n\n_${prefix}tasbih 33 se ek saath add, ${prefix}tasbih reset se zero._`);
      }
      case 'setcity': {
        if (!text) return usage('setcity Lahore');
        const ct = jstore.load('cities', {}); ct[uid] = clip(text, 60); jstore.save('cities');
        return reply(`✅ Aap ka default shehar: *${ct[uid]}*`);
      }
      case 'prayer': case 'qibla': {
        const city = await cityOf(c);
        const d = await getJ('https://api.aladhan.com/v1/timingsByAddress', { address: city, method: 1, school: 1 });
        const data = d?.data; if (!data?.timings) return reply('❌ Is shehar ke waqt nahi mile. Shehar ka naam saaf likho.');
        if (cmd === 'qibla') {
          const { latitude, longitude } = data.meta;
          const deg = qiblaBearing(latitude, longitude);
          return reply(`🕋 *Qibla — ${city}*\n\n🧭 Shumal (North) se ${deg.toFixed(1)}° — ${compass(deg)} ki taraf\n\n_Phone ke compass se milaa lein. Andaza hai, masjid ki simat ko tarjeeh dein._`);
        }
        const T = data.timings, tz = data.meta.timezone;
        const list = [['Fajr', T.Fajr], ['Sunrise', T.Sunrise], ['Dhuhr', T.Dhuhr], ['Asr', T.Asr], ['Maghrib', T.Maghrib], ['Isha', T.Isha]];
        const nowParts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
        const toMin = (s) => { const [h, m] = String(s).slice(0, 5).split(':').map(Number); return h * 60 + m; };
        const nowM = toMin(nowParts);
        const nxt = list.find(([, t]) => toMin(t) > nowM) || list[0];
        const h = data.date?.hijri;
        return reply(`🕌 *Namaz ke auqat — ${city}*\n${h ? `📅 ${h.day} ${h.month.en} ${h.year} AH\n` : ''}\n` +
          list.map(([n, t]) => `${n === nxt[0] ? '👉' : '▫️'} ${n.padEnd(8)} ${String(t).slice(0, 5)}`).join('\n') +
          `\n\n⏭️ Agli: *${nxt[0]}* ${String(nxt[1]).slice(0, 5)}\n_Hanafi Asr, Karachi method. Mehfooz rehne ke liye apni masjid ka waqt dekh lein._`);
      }
      case 'ramadan': {
        const r = daysToRamadan();
        if (!r) return reply('❌ Hisaab nahi ho saka.');
        if (r.inRamadan) return reply(`🌙 Ramadan chal raha hai — *${r.day}* Ramadan. Ramadan Mubarak!`);
        const dt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Karachi' }).format(r.date);
        return reply(`🌙 Ramadan mein *${r.days} din* baqi hain\n📅 Andaza: ${dt}\n\n_Chaand dekhne par 1 din aage peeche ho sakta hai._`);
      }
      case 'islamicdate': {
        const h = hijriParts();
        const g = fmtInZone('Asia/Karachi');
        return reply(`📅 *Islami tareekh:* ${h.day} ${h.monthName} ${h.year} AH\n🗓️ Angrezi: ${g}\n\n_Saudi (Umm al-Qura) calendar ke mutabiq; Pakistan mein chaand ki wajah se 1 din ka farq ho sakta hai._`);
      }
      case 'asma': {
        const d = (await getJ('https://api.aladhan.com/v1/asmaAlHusna'))?.data;
        if (!Array.isArray(d)) return reply('❌ Abhi nahi mila, baad mein try karo.');
        if ((text || '').toLowerCase() === 'all') return reply('🌟 *99 Asma-ul-Husna*\n\n' + d.map((x) => `${x.number}. ${x.name} — ${x.transliteration} (${x.en.meaning})`).join('\n'));
        const n = parseInt(text, 10);
        const x = d.find((y) => y.number === n) || pickOne(d);
        return reply(`🌟 *Asma-ul-Husna #${x.number}*\n\n${x.name}\n${x.transliteration}\n💬 ${x.en.meaning}\n\n_${prefix}asmaulhusna all — poori list_`);
      }
      case 'kalma': {
        const n = parseInt(text, 10) || 1;
        if (n === 2) return reply('☝️ *Doosra Kalma (Shahadat)*\n\nأَشْهَدُ أَنْ لَا إِلَٰهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُولُهُ\n\n📝 Main gawahi deta hoon ke Allah ke siwa koi ma\'bood nahi, wo akela hai, uska koi shareek nahi, aur gawahi deta hoon ke Muhammad ﷺ uske bande aur rasool hain.');
        return reply('☝️ *Pehla Kalma (Tayyab)*\n\nلَا إِلَٰهَ إِلَّا اللَّهُ مُحَمَّدٌ رَسُولُ اللَّهِ\n\n📝 Allah ke siwa koi ma\'bood nahi, Muhammad ﷺ Allah ke rasool hain.\n\n_Doosre kalme ke liye: ' + prefix + 'kalma 2_');
      }

      // ══════════ UTILITIES ══════════
      case 'weather': {
        const city = await cityOf(c);
        const d = await getJ(`https://wttr.in/${encodeURIComponent(city)}`, { format: 'j1' });
        const cur = d?.current_condition?.[0]; if (!cur) return reply('❌ Mausam nahi mila. Shehar ka naam saaf likho.');
        const area = d.nearest_area?.[0]?.areaName?.[0]?.value || city;
        const days = (d.weather || []).slice(0, 3).map((w) => `• ${w.date}: ${w.mintempC}°–${w.maxtempC}°C`).join('\n');
        return reply(`🌤️ *Mausam — ${area}*\n\n🌡️ ${cur.temp_C}°C (mehsoos ${cur.FeelsLikeC}°C)\n☁️ ${cur.weatherDesc?.[0]?.value}\n💧 Nami: ${cur.humidity}%\n💨 Hawa: ${cur.windspeedKmph} km/h\n\n📆 *Agle din*\n${days}`);
      }
      case 'time': {
        const z = resolveZone(text);
        if (!z) return reply(`❌ Shehar nahi pehchana. Misal: ${prefix}time london, ${prefix}time Asia/Tokyo`);
        return reply(`🕒 *${text || 'Pakistan'}*\n${fmtInZone(z)}\n(${z})`);
      }
      case 'date': {
        const h = hijriParts();
        return reply(`📅 ${fmtInZone('Asia/Karachi')}\n🌙 ${h.day} ${h.monthName} ${h.year} AH`);
      }
      case 'currency': {
        const p = text.toUpperCase().split(/\s+/).filter(Boolean);
        let amt = 1; if (p.length && /^[\d.]+$/.test(p[0])) amt = parseFloat(p.shift());
        const [f, t] = [p[0], p[1] || 'PKR'];
        if (!f || !/^[A-Z]{3}$/.test(f) || !/^[A-Z]{3}$/.test(t)) return usage('currency 100 usd pkr');
        const d = await getJ(`https://open.er-api.com/v6/latest/${f}`);
        const r = d?.rates?.[t]; if (!r) return reply('❌ Currency code galat hai ya rate nahi mila.');
        return reply(`💱 ${amt} ${f} = *${(amt * r).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${t}*\n\n_Rate bank ke rate se thora alag ho sakta hai._`);
      }
      case 'crypto': {
        const MAP = { btc: 'bitcoin', eth: 'ethereum', bnb: 'binancecoin', sol: 'solana', xrp: 'ripple', doge: 'dogecoin', ada: 'cardano', ltc: 'litecoin', trx: 'tron', ton: 'the-open-network', dot: 'polkadot', usdt: 'tether' };
        const keys = (text ? text.toLowerCase().split(/\s+/) : ['btc', 'eth', 'bnb', 'sol', 'xrp', 'doge']).filter((k) => MAP[k]).slice(0, 8);
        if (!keys.length) return reply(`❌ Coin nahi mila. Misal: ${prefix}crypto btc eth`);
        const d = await getJ('https://api.coingecko.com/api/v3/simple/price', { ids: keys.map((k) => MAP[k]).join(','), vs_currencies: 'usd,pkr', include_24hr_change: 'true' });
        const lines = keys.map((k) => { const x = d?.[MAP[k]]; if (!x) return `• ${k.toUpperCase()}: n/a`; const ch = x.usd_24h_change; return `• *${k.toUpperCase()}*  $${x.usd.toLocaleString('en-US')}  (Rs ${Math.round(x.pkr).toLocaleString('en-US')})  ${ch >= 0 ? '🟢' : '🔴'} ${ch?.toFixed(1)}%`; });
        return reply('🪙 *Crypto*\n\n' + lines.join('\n'));
      }
      case 'calc': {
        if (!text) return usage('calculate 12*(5+3)   ya   20% of 450');
        try { const v = safeCalc(text); return reply(`🧮 ${text}\n= *${Number.isInteger(v) ? v : +v.toFixed(8)}*`); } catch (_) { return reply('❌ Hisaab samajh nahi aaya. Misal: 12*(5+3), sqrt(81), 20% of 450'); }
      }
      case 'dict': {
        if (!text) return usage('dictionary beautiful');
        try {
          const d = await getJ(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(text.split(/\s+/)[0])}`);
          const e = d[0]; const mean = e.meanings.slice(0, 2).map((m) => `• _${m.partOfSpeech}_: ${m.definitions[0].definition}${m.definitions[0].example ? `\n   Misal: ${m.definitions[0].example}` : ''}`).join('\n');
          return reply(`📘 *${e.word}* ${e.phonetic || ''}\n\n${mean}`);
        } catch (_) { return reply('❌ Ye lafz dictionary mein nahi mila (sirf English).'); }
      }
      case 'wiki': {
        if (!text) return usage('wiki Pakistan   (Urdu ke liye: wiki ur پاکستان)');
        let lang = 'en', q = text; const m = text.match(/^(en|ur|ar|hi)\s+(.+)/i); if (m) { lang = m[1].toLowerCase(); q = m[2]; }
        const s = await getJ(`https://${lang}.wikipedia.org/w/api.php`, { action: 'query', list: 'search', srsearch: q, format: 'json', srlimit: 1 });
        const title = s?.query?.search?.[0]?.title; if (!title) return reply('❌ Wikipedia par kuch nahi mila.');
        const d = await getJ(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
        if (!d || !d.title) return reply('❌ Is topic ka khulasa nahi mil saka.');
        return reply(`📖 *${d.title}*\n\n${clip(d.extract || 'Khulasa maujood nahi.', 900)}\n\n🔗 ${d.content_urls?.desktop?.page || ''}`);
      }
      case 'news': {
        const xml = (await http.get('https://feeds.bbci.co.uk/urdu/rss.xml', { responseType: 'text' })).data;
        const items = [...String(xml).matchAll(/<item>[\s\S]*?<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>/g)].slice(0, 6);
        if (!items.length) return reply('❌ Khabrein abhi nahi mil sakeen.');
        return reply('📰 *Taaza khabrein (BBC Urdu)*\n\n' + items.map((x, i) => `${i + 1}. ${x[1].trim()}\n   ${x[2].trim()}`).join('\n\n'));
      }
      case 'shorturl': {
        if (!/^https?:\/\//i.test(text)) return usage('shorturl https://example.com/long/link');
        const r = await http.get('https://is.gd/create.php', { params: { format: 'simple', url: text }, responseType: 'text' });
        const link = typeof r.data === 'string' ? r.data.trim() : '';
        if (!/^https?:\/\/\S+$/.test(link)) return reply('❌ *Link chhota nahi ho saka*\n\nLink sahi hai ya nahi check karke dobara try karein.');
        return reply(`🔗 *Chhota link:*\n${link}`);
      }
      case 'password': {
        const n = Math.min(Math.max(parseInt(text, 10) || 14, 8), 40);
        const set = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*?';
        let p = ''; for (let i = 0; i < n; i++) p += set[rnd(set.length)];
        return reply(`🔐 \`${p}\`\n\n_Ye bot ne abhi banaya, kahin save nahi hota. Phir bhi apne zaroori accounts ke liye password manager behtar hai._`);
      }
      case 'ipinfo': {
        if (!/^[0-9a-fA-F:.]{3,45}$/.test(text)) return usage('ipinfo 8.8.8.8');
        const d = await getJ(`https://ipwho.is/${encodeURIComponent(text)}`);
        if (!d?.success) return reply('❌ IP ki maloomat nahi mili.');
        return reply(`🌐 IP: ${d.ip}\n\n🏳️ ${d.country}\n📍 ${d.region}, ${d.city}\n🏢 ${d.connection?.isp || 'n/a'}\n🕒 ${d.timezone?.id || 'n/a'}`);
      }
      case 'unit': {
        const m = text.match(/^([\d.]+)\s*([a-z]+)\s*(?:to|in)?\s*([a-z]+)$/i);
        if (!m) return reply(`❌ Usage: ${prefix}unit 5 km mile\nMisalen: 10 kg lb, 100 c f, 1 kanal marla, 2 maund kg`);
        const r = convertUnit(parseFloat(m[1]), m[2], m[3]);
        if (r === null) return reply('❌ Ye units aapas mein convert nahi ho sakte ya naam galat hai.');
        return reply(`📏 ${m[1]} ${m[2]} = *${+r.toFixed(4)} ${m[3]}*`);
      }
      case 'qr': {
        if (!text) return usage('qr https://link.com   ya koi bhi text');
        await sock.sendMessage(from, { image: { url: `https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=10&data=${encodeURIComponent(text)}` }, caption: FT.stylize('✅ *QR tayyar hai*\n📲 Scan karke kholein.') + FOOT }, { quoted: msg });
        return true;
      }

      // ══════════ GAMES ══════════
      case 'joke': {
        try {
          const d = await getJ('https://v2.jokeapi.dev/joke/Any', { 'safe-mode': '', blacklistFlags: 'nsfw,religious,political,racist,sexist,explicit' });
          const jt = d && !d.error ? (d.type === 'single' ? d.joke : (d.setup && d.delivery ? `${d.setup}\n\n${d.delivery}` : '')) : '';
          if (typeof jt === 'string' && jt.trim()) return reply('😂 ' + jt.trim());
        } catch (_) { /* local fallback */ }
        return reply('😂 ' + pickOne(JOKES));
      }
      case 'meme': {
        for (let i = 0; i < 2; i++) {
          try {
            const d = await getJ('https://meme-api.com/gimme/memes');
            if (d?.url && !d.nsfw) { await sock.sendMessage(from, { image: { url: d.url }, caption: '😂 ' + clip(d.title || 'Meme', 200) }, { quoted: msg }); return true; }
          } catch (_) { /* retry */ }
        }
        return reply('❌ Abhi meme nahi mila, dobara try karo.');
      }
      case 'riddle': {
        const [q, a] = pickOne(RIDDLES);
        games.set(from, { kind: 'riddle', answer: a, exp: Date.now() + 120000 });
        return reply(`🧩 *Paheli*\n\n${q}\n\n_Jawab: ${prefix}ans <jawab>   (2 minute)_`);
      }
      case 'truth': return reply('🫣 *Truth:* ' + pickOne(TRUTHS));
      case 'dare':  return reply('😈 *Dare:* ' + pickOne(DARES));
      case '8ball': {
        if (!text) return usage('8ball kya main kamyab hoonga?');
        return reply(`🎱 ${text}\n\n${pickOne(BALL)}`);
      }
      case 'pick': {
        const opts = text.split(/[,|/]|\sor\s|\syaa?\s/i).map((x) => x.trim()).filter(Boolean);
        if (opts.length < 2) return usage('pick chai, coffee, juice');
        return reply(`🎯 Meri pasand: *${pickOne(opts)}*`);
      }
      case 'flip': return reply(rnd(2) ? '🪙 *Heads* (Chit)' : '🪙 *Tails* (Pat)');
      case 'dice': {
        const n = Math.min(Math.max(parseInt(text, 10) || 1, 1), 5);
        const r = Array.from({ length: n }, () => 1 + rnd(6));
        return reply(`🎲 ${r.join(' + ')}${n > 1 ? ` = *${r.reduce((a, b) => a + b, 0)}*` : ''}`);
      }
      case 'rps': {
        const MAPS = { rock: 'rock', r: 'rock', pathar: 'rock', paper: 'paper', p: 'paper', kagaz: 'paper', scissors: 'scissors', s: 'scissors', qainchi: 'scissors' };
        const u = MAPS[(text || '').toLowerCase()]; if (!u) return usage('rps rock|paper|scissors');
        const b = pickOne(['rock', 'paper', 'scissors']);
        const em = { rock: '🪨', paper: '📄', scissors: '✂️' };
        const win = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
        const res = u === b ? '🤝 Barabar!' : win[u] === b ? '🏆 Aap jeet gaye!' : '😎 Main jeet gaya!';
        if (win[u] === b && u !== b) addScore(from, uid, name, 1);
        return reply(`Aap: ${em[u]}   Bot: ${em[b]}\n\n${res}`);
      }
      case 'quiz': {
        const d = await getJ('https://opentdb.com/api.php', { amount: 1, type: 'multiple', encode: 'url3986' });
        const q = d?.results?.[0]; if (!q) return reply('❌ Sawal nahi mila, dobara try karo.');
        const dec = (s) => decodeURIComponent(s);
        const opts = [dec(q.correct_answer), ...q.incorrect_answers.map(dec)].sort(() => rnd(3) - 1);
        const L = ['a', 'b', 'c', 'd'];
        const idx = opts.indexOf(dec(q.correct_answer));
        games.set(from, { kind: 'quiz', answer: L[idx], full: dec(q.correct_answer), exp: Date.now() + 60000 });
        return reply(`🧠 *Quiz* (${dec(q.category)})\n\n${dec(q.question)}\n\n${opts.map((o, i) => `${L[i].toUpperCase()}) ${o}`).join('\n')}\n\n_Jawab: ${prefix}ans a/b/c/d  (60 second)_`);
      }
      case 'mathgame': {
        const a = 2 + rnd(40), b = 2 + rnd(20), op = pickOne(['+', '-', '*']);
        const ans = op === '+' ? a + b : op === '-' ? a - b : a * b;
        games.set(from, { kind: 'math', answer: String(ans), exp: Date.now() + 45000 });
        return reply(`➕ *Math Game*\n\n${a} ${op === '*' ? '×' : op} ${b} = ?\n\n_${prefix}ans <jawab>  (45 second)_`);
      }
      case 'wordgame': {
        const w = pickOne(WORDS);
        const sc = w.split('').sort(() => rnd(3) - 1).join('');
        games.set(from, { kind: 'word', answer: w, exp: Date.now() + 60000 });
        return reply(`🔤 *Word Game*\n\nIs lafz ko seedha karo:\n*${sc === w ? w.split('').reverse().join('') : sc}*\n\n_${prefix}ans <lafz>  (60 second)_`);
      }
      case 'guess': {
        const g = games.get(from);
        const n = parseInt(text, 10);
        if (!text || !g || g.kind !== 'guess' || g.exp < Date.now()) {
          if (!text) { games.set(from, { kind: 'guess', answer: String(1 + rnd(100)), tries: 0, exp: Date.now() + 300000 }); return reply(`🔢 Main ne 1 se 100 ke beech number socha hai.\nAndaza lagao: ${prefix}guess 50`); }
          return reply(`❌ Pehle ${prefix}guess likh kar game shuru karo.`);
        }
        if (!n) return usage('guess 50');
        g.tries++;
        const t = parseInt(g.answer, 10);
        if (n === t) { games.delete(from); const pts = Math.max(1, 6 - g.tries); const tot = addScore(from, uid, name, pts); return reply(`🎉 Sahi! Number *${t}* tha.\n${g.tries} koshishon mein, +${pts} points (kul ${tot}).`); }
        return reply(n < t ? '⬆️ Number is se *bara* hai.' : '⬇️ Number is se *chhota* hai.');
      }
      case 'ans': {
        const g = games.get(from);
        if (!g || g.exp < Date.now()) { games.delete(from); return reply(`❌ Koi game nahi chal raha. ${prefix}quiz, ${prefix}riddle, ${prefix}mathgame ya ${prefix}wordgame likho.`); }
        if (g.kind === 'guess') return reply(`Ye guess game hai: ${prefix}guess <number>`);
        const a = (text || '').toLowerCase().trim();
        if (!a) return usage('ans <jawab>');
        const ok = g.kind === 'riddle' ? (a.includes(g.answer) || g.answer.includes(a) && a.length > 2) : a === g.answer;
        if (!ok) return reply('❌ Galat, dobara koshish karo!');
        games.delete(from);
        const tot = addScore(from, uid, name, 1);
        return reply(`✅ Sahi jawab${g.full ? `: *${g.full}*` : g.kind === 'riddle' ? `: *${g.answer}*` : ''}!\n🏅 +1 point (kul ${tot})`);
      }
      case 'score': {
        const row = scores()[from]?.[uid];
        return reply(`🏅 ${name}, aap ke points: *${row?.pts || 0}*`);
      }
      case 'leaderboard': {
        const rows = Object.values(scores()[from] || {}).sort((a, b) => b.pts - a.pts).slice(0, 10);
        if (!rows.length) return reply(`Abhi koi score nahi. ${prefix}quiz ya ${prefix}mathgame khelo!`);
        return reply('🏆 *Leaderboard*\n\n' + rows.map((r, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${r.name} — ${r.pts}`).join('\n'));
      }
      case 'fancy': {
        let t = text, only = null;
        const mm = t.match(/^(\d{1,2})\s+([\s\S]+)/);
        if (mm && FT.STYLES[parseInt(mm[1], 10) - 1]) { only = parseInt(mm[1], 10) - 1; t = mm[2]; }
        if (!t) t = quotedText(c.m);
        t = clip(String(t || '').trim(), 250);
        if (!t) return usage('fancy Currency Crypto   (ya kisi message ko reply karke .fancy)');
        if (only !== null) return c.reply(FT.STYLES[only].f(t));      // ek style: seedha copy karne layak
        const lines = FT.STYLES.map((st, i) => `${i + 1}. ${st.f(t)}`).join('\n');
        return c.reply(`✨ ${FT.boldify('FANCY TEXT')} ✨\n\n${lines}\n\n💡 Sirf ek style chahiye? ${prefix}fancy 2 ${clip(t, 20)}`);
      }
      case 'apicheck': {
        if (!c.authorized) return reply('❌ Ye command sirf bot owner ke liye hai.');
        const T = [
          ['Namaz (Aladhan)', 'https://api.aladhan.com/v1/timingsByAddress?address=Karachi&method=1'],
          ['Quran', 'https://api.alquran.cloud/v1/ayah/1:1'], ['Hadith', 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/urd-bukhari/1.json'],
          ['Asma-ul-Husna', 'https://api.aladhan.com/v1/asmaAlHusna'], ['Currency', 'https://open.er-api.com/v6/latest/USD'],
          ['Crypto', 'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd'], ['Weather', 'https://wttr.in/Karachi?format=j1'],
          ['Quiz', 'https://opentdb.com/api.php?amount=1'], ['Joke', 'https://v2.jokeapi.dev/joke/Any?safe-mode'], ['Meme', 'https://meme-api.com/gimme/memes'],
          ['Wikipedia', 'https://en.wikipedia.org/api/rest_v1/page/summary/Pakistan'], ['Dictionary', 'https://api.dictionaryapi.dev/api/v2/entries/en/hello'],
          ['Short URL', 'https://is.gd/create.php?format=simple&url=https://example.com'], ['IP info', 'https://ipwho.is/8.8.8.8'],
          ['QR', 'https://api.qrserver.com/v1/create-qr-code/?size=50x50&data=ok'], ['News (BBC Urdu)', 'https://feeds.bbci.co.uk/urdu/rss.xml'],
        ];
        const rows = await Promise.all(T.map(async ([n, u]) => {
          const t0 = Date.now();
          try { await http.get(u, { timeout: 9000, responseType: 'text', validateStatus: (x) => x < 400 }); return `✅ ${n} (${Date.now() - t0}ms)`; }
          catch (e) { return `❌ ${n} — ${e.response ? 'HTTP ' + e.response.status : (e.code || 'no reply')}`; }
        }));
        const bad = rows.filter((x) => x.startsWith('❌')).length;
        return reply(rows.join('\n') + `\n\n${bad ? `⚠️ ${bad} service band hain — unki commands abhi error dengi.` : '🟢 Sab services chal rahi hain.'}`);
      }
      default: return false;
    }
  } catch (e) {
    if (react) react('⚠️');
    const svc = SERVICE[cmd] || 'Ye service';
    const why = (e && (e.code === 'ECONNABORTED' || /timeout/i.test(e.message || ''))) ? 'jawab dene mein bohat der lagi'
      : (e && e.response) ? `server ne error diya (${e.response.status})` : 'server se rabta nahi ho saka';
    console.warn(`[Part1] .${cmdRaw} failed: ${e && e.message}`);
    return reply(`⚠️ *${svc}* abhi available nahi\n\nWajah: ${why}.\n🔁 Thori der baad dobara try karein.`);
  }
}

// 30 second se zyada ki command bot ko hang na kare
async function handleSafe(cmdRaw, c) {
  let timer;
  const guard = new Promise((res) => { timer = setTimeout(() => res('__timeout__'), parseInt(process.env.PART1_TIMEOUT_MS, 10) || 30000); });
  try {
    const r = await Promise.race([handle(cmdRaw, c), guard]);
    if (r === '__timeout__') { await c.reply('⚠️ Command ka waqt khatam ho gaya.\n🔁 Thori der baad dobara try karein.'); return true; }
    return r;
  } catch (_) { return true; } finally { clearTimeout(timer); }
}

function menuText(p) {
  return `
🕌 𝐈𝐒𝐋𝐀𝐌𝐈𝐂
✦ ${p}prayer [shehar]  ✦ ${p}qibla  ✦ ${p}quran 2:255
✦ ${p}ayah  ✦ ${p}surah 36  ✦ ${p}translation 2:255 en
✦ ${p}hadith  ✦ ${p}dua [list]  ✦ ${p}tasbih
✦ ${p}ramadan  ✦ ${p}islamicdate  ✦ ${p}asmaulhusna
✦ ${p}kalma  ✦ ${p}setcity <shehar>

🛠️ 𝐔𝐓𝐈𝐋𝐈𝐓𝐈𝐄𝐒
✦ ${p}weather [shehar]  ✦ ${p}time <shehar>  ✦ ${p}date
✦ ${p}currency 100 usd pkr  ✦ ${p}crypto btc
✦ ${p}calculate 12*5  ✦ ${p}unit 5 km mile
✦ ${p}dictionary <word>  ✦ ${p}wiki <topic>  ✦ ${p}news
✦ ${p}shorturl <link>  ✦ ${p}qr <text>  ✦ ${p}password
✦ ${p}ipinfo <ip>

🎮 𝐆𝐀𝐌𝐄𝐒 & 𝐅𝐔𝐍
✦ ${p}joke  ✦ ${p}meme  ✦ ${p}riddle  ✦ ${p}truth  ✦ ${p}dare
✦ ${p}quiz  ✦ ${p}mathgame  ✦ ${p}wordgame  ✦ ${p}guess
✦ ${p}ans <jawab>  ✦ ${p}rps  ✦ ${p}flip  ✦ ${p}dice
✦ ${p}8ball <sawal>  ✦ ${p}pick a, b, c
✦ ${p}score  ✦ ${p}leaderboard

🩺 𝐎𝐖𝐍𝐄𝐑 𝐓𝐎𝐎𝐋
✦ ${p}apicheck  (sab online services ka test)
`;
}

module.exports = { COMMANDS, handle: handleSafe, _handleRaw: handle, ALIASES, menuText, _t: { safeCalc, convertUnit, resolveZone, hijriParts, daysToRamadan, qiblaBearing } };
