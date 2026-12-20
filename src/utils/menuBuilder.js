'use strict';
// ============================================================
//  .menu design — image CAPTION ke liye (fancy bold Unicode + boxes)
//  - Categories ka order yahin tay hai.
//  - Caption limit se lamba ho to menu categories ke hisaab se kayi image-captions
//    mein baant diya jata hai (koi command silently kaati nahi jati).
//  - Naye commands (Part 2, AI wagera) ke liye sirf neeche CATEGORIES list mein naam jodein.
// ============================================================

// WhatsApp image caption ke liye mehfooz hadd (UTF-16 units; fancy bold letter = 2 units).
// Agar aap ka WhatsApp bara caption allow karta hai to env MENU_CAPTION_MAX barha sakte hain.
const DEFAULT_LIMIT = 1000;

// A-Z / a-z / 0-9  →  𝐀-𝐙 / 𝐚-𝐳 / 𝟎-𝟗
function fancy(str) {
  let out = '';
  for (const ch of String(str)) {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90)        out += String.fromCodePoint(0x1D400 + (c - 65));
    else if (c >= 97 && c <= 122)  out += String.fromCodePoint(0x1D41A + (c - 97));
    else if (c >= 48 && c <= 57)   out += String.fromCodePoint(0x1D7CE + (c - 48));
    else out += ch;
  }
  return out;
}

// Order yahi rahega. Har naam = asal command (alias nahi). Duplicate khud hat jate hain.
const CATEGORIES = [
  { icon: '🕌', title: 'ISLAMIC COMMANDS',  cmds: ['prayer', 'qibla', 'quran', 'ayah', 'surah', 'translation', 'hadith', 'dua', 'tasbih', 'ramadan', 'islamicdate', 'asmaulhusna', 'kalma', 'setcity'] },
  { icon: '📥', title: 'DOWNLOAD COMMANDS', cmds: ['t', 'song'] },
  { icon: '👥', title: 'GROUP COMMANDS',    cmds: ['kick', 'add', 'promote', 'demote', 'mute', 'unmute', 'tagall', 'hidetag', 'groupinfo', 'resetlink', 'invite', 'gname', 'gdesc', 'del', 'poll', 'out', 'antilink', 'leave'] },
  { icon: '👑', title: 'OWNER COMMANDS',    cmds: ['owner', 'settings', 'status', 'antidel', 'vonce', 'autoreact', 'newgc', 'apicheck', 'diag'] },
  { icon: '⚙️', title: 'UTILITIES',         cmds: ['weather', 'time', 'date', 'currency', 'crypto', 'calculate', 'unit', 'dictionary', 'wiki', 'news', 'shorturl', 'qr', 'password', 'ipinfo', 'fancy'] },
  { icon: '🎮', title: 'GAMES',             cmds: ['joke', 'meme', 'riddle', 'truth', 'dare', 'quiz', 'mathgame', 'wordgame', 'guess', 'ans', 'rps', 'flip', 'dice', '8ball', 'pick', 'score', 'leaderboard'] },
  { icon: '🤖', title: 'AI COMMANDS',       cmds: [] },   // Part 2 mein bharengi
  { icon: '🛠️', title: 'OTHER COMMANDS',    cmds: ['s', 'v', 'save', 'menu'] },
];

const LINE = '━━━━━━━━━━━━━━━━━━━━';

function headerBlock() {
  return `╭━━━〔 🤖 ${fancy('TEAM 313 BOT')} 〕━━━╮\n` +
         `┃ 👑 ${fancy('OWNER & TEAM')}\n` +
         `┃ 𓆩 ${fancy('ZAVIYAAR')} 🦅 ${fancy('313')} 🤝 𓆪\n` +
         `╰${LINE}╯`;
}
function boxTitle(cat, part, parts) {
  return `╭━━━〔 ${cat.icon} ${fancy(cat.title)}${parts > 1 ? ` ${fancy(`${part}/${parts}`)}` : ''} 〕━━━╮`;
}
const boxBottom = `╰${LINE}╯`;
const cmdLine = (p, c) => `┃ ◈ ${p}${fancy(c.toUpperCase())}`;

function footerBlock(groupLink) {
  if (!groupLink) return '';
  return `╭━━━〔 🌐 ${fancy('OFFICIAL GROUP')} 〕━━━╮\n┃ ${groupLink}\n╰${LINE}╯`;
}

// Ek category ko limit ke andar kayi hisson mein baantna (zaroorat ho tabhi)
function categoryBlocks(cat, p, limit, seen) {
  const cmds = [];
  for (const c of cat.cmds) { if (!seen.has(c)) { seen.add(c); cmds.push(c); } }
  const lines = cmds.length ? cmds.map((c) => cmdLine(p, c)) : [`┃ ⏳ ${fancy('COMING SOON')}`];
  const whole = `${boxTitle(cat, 1, 1)}\n${lines.join('\n')}\n${boxBottom}`;
  if (whole.length <= limit) return [whole];
  // limit se bara — lines ko parts mein todo
  const overhead = boxTitle(cat, 9, 9).length + boxBottom.length + 2;
  const parts = []; let cur = [];
  let used = overhead;
  for (const l of lines) {
    if (used + l.length + 1 > limit && cur.length) { parts.push(cur); cur = []; used = overhead; }
    cur.push(l); used += l.length + 1;
  }
  if (cur.length) parts.push(cur);
  return parts.map((ls, i) => `${boxTitle(cat, i + 1, parts.length)}\n${ls.join('\n')}\n${boxBottom}`);
}

/**
 * Menu ke captions ki list lautata hai (aam tor par 2-3). Har caption <= limit.
 * Tamam commands in captions mein maujood hoti hain, kuch bhi kaata nahi jata.
 */
function buildMenuCaptions(p = '.', opts = {}) {
  const limit = Math.max(300, parseInt(opts.limit || process.env.MENU_CAPTION_MAX, 10) || DEFAULT_LIMIT);
  const seen = new Set();
  const blocks = [headerBlock()];
  for (const cat of CATEGORIES) blocks.push(...categoryBlocks(cat, p, limit, seen));
  const foot = footerBlock(opts.groupLink); if (foot) blocks.push(foot);

  const captions = []; let cur = '';
  for (const b of blocks) {
    const joined = cur ? `${cur}\n\n${b}` : b;
    if (joined.length <= limit) cur = joined;
    else { if (cur) captions.push(cur); cur = b; }
  }
  if (cur) captions.push(cur);
  return captions;
}


// WhatsApp image caption ki asal hadd ~3072 characters hai; 3000 code points tak mehfooz.
const SINGLE_CAPTION_MAX = 3000;
const cpLen = (t) => Array.from(t).length;

/**
 * POORA menu ek hi string (ek hi image-caption) mein lautata hai.
 * Koi split nahi hota. Agar kabhi bahut lamba ho jaye to pehle blocks ke darmiyan ki
 * khali lines hata kar compact kiya jata hai (commands kabhi kaate nahi jate).
 */
function buildMenuCaption(p = '.', opts = {}) {
  const seen = new Set();
  const blocks = [headerBlock()];
  for (const cat of CATEGORIES) blocks.push(...categoryBlocks(cat, p, Infinity, seen));
  const foot = footerBlock(opts.groupLink); if (foot) blocks.push(foot);
  let text = blocks.join('\n\n');
  if (cpLen(text) > SINGLE_CAPTION_MAX) text = blocks.join('\n');
  return text;
}

module.exports = { buildMenuCaption, buildMenuCaptions, fancy, CATEGORIES, DEFAULT_LIMIT };
