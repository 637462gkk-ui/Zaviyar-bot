'use strict';
// ============================================================
//  TEAM 313 BOT — src/commands/index.js  (TRIMMED EDITION)
//
//  Sirf yeh features bache hain:
//    1. .save            — status / media owner ke inbox mein save
//    2. .s / .sticker    — pic se sticker      (messageHandler mein)
//    3. .v               — view-once unlock    (messageHandler mein)
//    4. Anti-delete      — deleted msg owner ke inbox mein (messageHandler)
//    5. Auto status view + react               (messageHandler)
//    6. .t               — TikTok video download
//    7. .song / .mp3     — YouTube se MP3 (naam ya link)
//    8. Anti-link        — group mein link delete (.antilink on/off)
//    9. Group commands   — kick add promote demote mute unmute tagall
//                          hidetag groupinfo resetlink invite gdesc gname
//                          poll out del leave newgc
// ============================================================

const axios  = require('axios');
const config = require('../config/config');
const { isSuperAdmin, isBotOwner, logger } = require('../utils/helpers');
const { downloadTikTok, downloadTikTokNoWm, downloadYouTubeMP3 } = require('../apis/downloader');
const G = require('../utils/groupUtils');
const P1 = require('./extra/part1');
const FT = require('../utils/fancyText');
const BRAND_FOOT = FT.brandFooter('\n\n');
const fs = require('fs');
const path = require('path');

// Menu / owner picture (src/assets/team313.jpg) — read once, reused
let _pic;
function getPic() {
  if (_pic === undefined) {
    try { _pic = fs.readFileSync(path.join(__dirname, '..', 'assets', 'team313.jpg')); } catch (_) { _pic = null; }
  }
  return _pic;
}

// Sends picture + caption (like the goodbye card); falls back to plain text if the picture is missing.
async function sendCard(sock, jid, caption, quoted) {
  const img = getPic();
  if (img) {
    try { await sock.sendMessage(jid, { image: img, caption }, { quoted }); return; } catch (_) { /* fall through */ }
  }
  await sock.sendMessage(jid, { text: caption }, { quoted });
}

// ─── BAILEYS ESM LAZY LOADER ─────────────────────────────────────────────────
let _baileys = null;
async function getBaileys() {
  if (!_baileys) _baileys = global.__baileys || await import('@whiskeysockets/baileys');
  if (!global.__baileys) global.__baileys = _baileys;
  return _baileys;
}

const NOOP_LOGGER = {
  level: 'silent',
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
  child() { return NOOP_LOGGER; },
};

// ─── MESSAGE HELPERS ─────────────────────────────────────────────────────────
function unwrapMessage(message) {
  let cur = message;
  for (let i = 0; i < 5 && cur; i++) {
    const inner =
      cur.ephemeralMessage?.message ||
      cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message ||
      cur.viewOnceMessageV2Extension?.message ||
      cur.documentWithCaptionMessage?.message;
    if (!inner) break;
    cur = inner;
  }
  return cur || {};
}

function getBody(m) {
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    ''
  );
}

function getContext(m) {
  if (!m) return null;
  const k = Object.keys(m).find(key => m[key] && typeof m[key] === 'object' && m[key].contextInfo);
  return k ? m[k].contextInfo : null;
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch (_) { return ''; }
}

function parseSwitch(arg, current) {
  const a = String(arg || '').toLowerCase();
  if (!a) return !current;
  if (['on', '1', 'yes', 'enable', 'true'].includes(a)) return true;
  if (['off', '0', 'no', 'disable', 'false'].includes(a)) return false;
  return null;
}

const persistSettings = (sessionId) => {
  try { if (global.__persistSettings) global.__persistSettings(sessionId); } catch (_) { /* ignore */ }
};

async function fetchBuffer(url, maxBytes = 64 * 1024 * 1024) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 90_000,
    maxContentLength: maxBytes,
    maxBodyLength: maxBytes,
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  return Buffer.from(res.data);
}

// ─── MENU ────────────────────────────────────────────────────────────────────
function buildMenu(p) {
  return (
`╔═══〔 🤖 𝐓𝐄𝐀𝐌 𝟑𝟏𝟑 𝐁𝐎𝐓 〕═══╗

🚩 شکر ادا کرو میری ماں کی تربیت کا، ورنہ میرا وار تجھے نسلوں تک یاد رہتا۔

👑 𝐎𝐖𝐍𝐄𝐑 𝐈𝐍𝐅𝐎𝐑𝐌𝐀𝐓𝐈𝐎𝐍

✦ 𝐍𝐚𝐦𝐞: 𓆩𝐙𝐚𝐯𝐢𝐲𝐚𝐚𝐫𓆪 ❤️

━━━━━━━━━━━━━━━━━━

📥 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃 𝐂𝐎𝐌𝐌𝐀𝐍𝐃𝐒

1. ✦ "${p}t <link>"
2. ✦ "${p}song <name / YouTube link>"

👑 𝐎𝐖𝐍𝐄𝐑 𝐂𝐎𝐌𝐌𝐀𝐍𝐃𝐒

3. ✦ "${p}owner"

🖼️ 𝐌𝐄𝐃𝐈𝐀 𝐂𝐎𝐌𝐌𝐀𝐍𝐃𝐒

4. ✦ "${p}s"
5. ✦ "${p}v"
6. ✦ "${p}save"

👥 𝐆𝐑𝐎𝐔𝐏 𝐌𝐀𝐍𝐀𝐆𝐄𝐌𝐄𝐍𝐓

7. ✦ "${p}kick"
8. ✦ "${p}add"
9. ✦ "${p}promote"
10. ✦ "${p}demote"
11. ✦ "${p}mute"
12. ✦ "${p}unmute"
13. ✦ "${p}tagall"
14. ✦ "${p}hidetag"
15. ✦ "${p}groupinfo"
16. ✦ "${p}resetlink"
17. ✦ "${p}invite"
18. ✦ "${p}gname"
19. ✦ "${p}gdesc"
20. ✦ "${p}del"
21. ✦ "${p}poll"
22. ✦ "${p}out"
23. ✦ "${p}antilink on/off"
24. ✦ "${p}leave"
25. ✦ "${p}newgc"

⚙️ 𝐁𝐎𝐓 𝐒𝐄𝐓𝐓𝐈𝐍𝐆𝐒

26. ✦ "${p}settings"
27. ✦ "${p}status on/off"
28. ✦ "${p}antidel on/off"
29. ✦ "${p}vonce on/off"
30. ✦ "${p}autoreact on/off"

${P1.menuText(p)}
━━━━━━━━━━━━━━━━━━

🌐 𝐎𝐅𝐅𝐈𝐂𝐈𝐀𝐋 𝐆𝐑𝐎𝐔𝐏

🔗 https://chat.whatsapp.com/Gsqu5syeLIn6DPSwUmSswt?s=cl&p=a&iam=2

━━━━━━━━━━━━━━━━━━

🚀 𝐖𝐀𝐍𝐓 𝐘𝐎𝐔𝐑 𝐎𝐖𝐍 𝐖𝐇𝐀𝐓𝐒𝐀𝐏𝐏 𝐁𝐎𝐓?

Apna khud ka WhatsApp Bot banwana chahte hain?

Aapke apne naam se, aapke apne number par, aapki ownership ke saath professional bot develop karke diya jayega.

🔥 Yeh sirf hamara TEST VERSION hai!

Aapko is se bhi behtar, stylish aur advanced bot bana kar diya jayega.

📩 𝐂𝐎𝐍𝐓𝐀𝐂𝐓 𝐎𝐖𝐍𝐄𝐑

👑 𓆩𝐙𝐚𝐯𝐢𝐲𝐚𝐚𝐫𓆪 ❤️

+923494807155

+923484304981

╚═══〔 ⚡ 𝐓𝐄𝐀𝐌 𝟑𝟏𝟑 〕═══╝`
  );
}

// ─── YOUTUBE HELPERS ─────────────────────────────────────────────────────────
const MAX_SONG_SECONDS = 20 * 60;

function extractYouTubeId(s) {
  const m = String(s || '').match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

async function searchYouTube(query) {
  let yts;
  try { yts = require('yt-search'); } catch (_) { return { error: 'SEARCH_UNAVAILABLE' }; }
  try {
    const r = await yts(query);
    const v = (r.videos || []).find(x => x.seconds > 0 && x.seconds <= MAX_SONG_SECONDS);
    if (!v) return { error: 'NOT_FOUND' };
    return { url: v.url, title: v.title, seconds: v.seconds, author: v.author?.name || '' };
  } catch (e) {
    logger.error('[Song] yt-search error:', e.message);
    return { error: 'SEARCH_FAILED' };
  }
}

function pickDownloadUrl(result) {
  const r = result || {};
  return r.download_url || r.downloadUrl || r.file || r.url || r.link || r.data?.download_url || null;
}

// ─── GROUP HELPERS ───────────────────────────────────────────────────────────
function resolveTargets(ctx) {
  const set = new Set(ctx?.mentionedJid || []);
  if (!set.size && ctx?.participant && ctx?.quotedMessage) set.add(ctx.participant);
  return [...set];
}

async function updateParticipants(sock, groupJid, jids, action) {
  const out = { ok: [], fail: [] };
  for (const jid of jids) {
    try {
      const r = await sock.groupParticipantsUpdate(groupJid, [jid], action);
      const status = String(r?.[0]?.status ?? '200');
      (status === '200' ? out.ok : out.fail).push({ jid, status });
    } catch (e) {
      out.fail.push({ jid, status: e.message || 'error' });
    }
  }
  return out;
}

function summarise(okText, res) {
  const lines = [];
  if (res.ok.length) lines.push(`✅ ${okText}: ${res.ok.map(x => G.mentionLabel(x.jid)).join(' ')}`);
  if (res.fail.length) {
    lines.push(`❌ Fail (${res.fail.length}): ${res.fail.map(x => `${G.mentionLabel(x.jid)} [${x.status}]`).join(' ')}`);
    lines.push('ℹ️ Aam wajah: group owner / admin ko hata nahi sakte, ya bot admin nahi hai.');
  }
  return { text: lines.join('\n'), mentions: [...res.ok, ...res.fail].map(x => x.jid) };
}

const ADD_STATUS = {
  '200': '✅ add ho gaya',
  '409': 'pehle se group mein hai',
  '403': 'privacy settings ki wajah se direct add nahi ho sakta (invite link bhejo)',
  '408': 'haal hi mein group chhoda hai, thori der baad try karo',
  '401': 'is number ne bot ko block kiya hua hai',
  '404': 'yeh number WhatsApp par nahi hai',
};

const GROUP_CMDS = new Set([
  'kick', 'remove', 'add', 'promote', 'demote', 'mute', 'close', 'unmute', 'open',
  'tagall', 'hidetag', 'groupinfo', 'ginfo', 'resetlink', 'revoke',
  'invite', 'glink', 'grouplink', 'gdesc', 'updategdesc', 'gname', 'updategname',
  'leave', 'leavegc', 'leftgc', 'poll', 'npoll', 'out', 'del', 'delete',
]);

// ═════════════════════════════════════════════════════════════════════════════
//  GROUP COMMANDS
// ═════════════════════════════════════════════════════════════════════════════
async function handleGroup(cmd, c) {
  const { sock, msg, from, text, reply, prefix, authorized, senderIds, m } = c;

  if (!from.endsWith('@g.us')) return reply('❌ Yeh command sirf group mein chalti hai.');

  const meta = await c.getMeta();
  if (!meta) return reply('❌ Group ki info nahi mil saki. Thori der baad dobara try karo.');

  const isAdmin  = authorized || G.isAdminOf(meta, senderIds);
  const botAdmin = G.isBotAdmin(sock, meta);
  const ctx      = getContext(m);

  const needAdmin    = () => reply('❌ Sirf group admin yeh command use kar sakta hai.');
  const needBotAdmin = () => reply('❌ Pehle bot ko is group ka admin banao, phir command chalegi.');

  switch (cmd) {
    // ── KICK ──────────────────────────────────────────────────────────────
    case 'kick':
    case 'remove': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      const targets = resolveTargets(ctx).filter(j => !G.isSelf(sock, j));
      if (!targets.length) {
        return reply(`❌ Jisko nikalna hai usay @tag karo ya uske message par reply karo.\nUsage: ${prefix}kick @user`);
      }
      const res = await updateParticipants(sock, from, targets, 'remove');
      const s = summarise('Nikal diye', res);
      return reply(s.text, { mentions: s.mentions });
    }

    // ── ADD ───────────────────────────────────────────────────────────────
    case 'add': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      const nums = [...new Set((text.match(/\d{7,15}/g) || []))];
      if (!nums.length) return reply(`❌ Usage: ${prefix}add 923001234567`);
      const lines = [];
      for (const n of nums.slice(0, 10)) {
        try {
          const r = await sock.groupParticipantsUpdate(from, [`${n}@s.whatsapp.net`], 'add');
          const st = String(r?.[0]?.status ?? '200');
          lines.push(`+${n}: ${ADD_STATUS[st] || `fail (code ${st})`}`);
        } catch (e) {
          lines.push(`+${n}: ❌ ${e.message}`);
        }
      }
      return reply(lines.join('\n'));
    }

    // ── PROMOTE / DEMOTE ──────────────────────────────────────────────────
    case 'promote':
    case 'demote': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      const targets = resolveTargets(ctx).filter(j => !G.isSelf(sock, j));
      if (!targets.length) return reply(`❌ Usage: ${prefix}${cmd} @user  (ya uske message par reply karo)`);
      const res = await updateParticipants(sock, from, targets, cmd);
      const s = summarise(cmd === 'promote' ? 'Admin bana diye' : 'Admin se hata diye', res);
      return reply(s.text, { mentions: s.mentions });
    }

    // ── MUTE / UNMUTE ─────────────────────────────────────────────────────
    case 'mute':
    case 'close':
    case 'unmute':
    case 'open': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      const lock = cmd === 'mute' || cmd === 'close';
      try {
        await sock.groupSettingUpdate(from, lock ? 'announcement' : 'not_announcement');
        return reply(lock
          ? '🔇 Group band: ab sirf admins message kar sakte hain.'
          : '🔊 Group khul gaya: ab sab message kar sakte hain.');
      } catch (e) {
        return reply('❌ Setting change nahi hui: ' + e.message);
      }
    }

    // ── TAGALL / HIDETAG ──────────────────────────────────────────────────
    case 'tagall': {
      if (!isAdmin) return needAdmin();
      const ids = meta.participants.map(p => p.id);
      const head = `📣 ${text || 'Sab log dhyan dein!'}`;
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const tags  = chunk.map(j => `@${G.jidNum(j)}`).join(' ');
        await sock.sendMessage(from, { text: `${head}\n\n${tags}`, mentions: chunk }, { quoted: msg });
      }
      return true;
    }

    case 'hidetag': {
      if (!isAdmin) return needAdmin();
      const quotedText = ctx?.quotedMessage
        ? (ctx.quotedMessage.conversation || ctx.quotedMessage.extendedTextMessage?.text || '')
        : '';
      const out = text || quotedText;
      if (!out) return reply(`❌ Usage: ${prefix}hidetag <message>`);
      await sock.sendMessage(from, { text: out, mentions: meta.participants.map(p => p.id) });
      return true;
    }

    // ── GROUP INFO ────────────────────────────────────────────────────────
    case 'groupinfo':
    case 'ginfo': {
      const admins = meta.participants.filter(p => p.admin).length;
      const S = global.__getSettings ? global.__getSettings(c.sessionId) : null;
      const antilink = S?.antiLinkGroups?.includes(from) ? 'ON' : 'OFF';
      return reply(
        `👥 *GROUP INFO*\n\n` +
        `📛 Naam: ${meta.subject}\n` +
        `👤 Members: ${meta.participants.length}\n` +
        `👑 Admins: ${admins}\n` +
        `🔒 Message: ${meta.announce ? 'sirf admins' : 'sab'}\n` +
        `🔗 Anti-link: ${antilink}\n` +
        `📅 Bana: ${meta.creation ? new Date(meta.creation * 1000).toDateString() : 'unknown'}\n` +
        `📝 Description: ${(meta.desc || 'koi nahi').slice(0, 300)}\n` +
        `🆔 ${from}`
      );
    }

    // ── INVITE LINK ───────────────────────────────────────────────────────
    case 'resetlink':
    case 'revoke': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      try {
        let code = await sock.groupRevokeInvite(from);
        if (typeof code !== 'string') code = await sock.groupInviteCode(from);
        return reply(`🔗 *Naya invite link:*\nhttps://chat.whatsapp.com/${code}`);
      } catch (e) {
        return reply('❌ Link reset nahi hua: ' + e.message);
      }
    }

    case 'invite':
    case 'glink':
    case 'grouplink': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      try {
        const code = await sock.groupInviteCode(from);
        return reply(`🔗 *Group invite link:*\nhttps://chat.whatsapp.com/${code}`);
      } catch (e) {
        return reply('❌ Link nahi mila: ' + e.message);
      }
    }

    // ── DESCRIPTION / NAME ────────────────────────────────────────────────
    case 'gdesc':
    case 'updategdesc': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      if (!text) return reply(`❌ Usage: ${prefix}gdesc <nayi description>`);
      try {
        await sock.groupUpdateDescription(from, text.slice(0, 2048));
        return reply('✅ Group description update ho gayi.');
      } catch (e) {
        return reply('❌ Description update nahi hui: ' + e.message);
      }
    }

    case 'gname':
    case 'updategname': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      if (!text) return reply(`❌ Usage: ${prefix}gname <naya naam>`);
      if (text.length > 100) return reply('❌ Naam 100 characters se chota rakho.');
      try {
        await sock.groupUpdateSubject(from, text);
        return reply(`✅ Group ka naam ab: *${text}*`);
      } catch (e) {
        return reply('❌ Naam change nahi hua: ' + e.message);
      }
    }

    // ── POLL ──────────────────────────────────────────────────────────────
    case 'poll':
    case 'npoll': {
      let question = '';
      let options  = [];
      if (text.includes('|')) {
        [question, ...options] = text.split('|').map(s => s.trim());
      } else if (text.includes(';')) {
        const [q, rest] = text.split(';');
        question = (q || '').trim();
        options  = (rest || '').split(',').map(s => s.trim());
      }
      options = options.filter(Boolean);
      if (!question || options.length < 2) {
        return reply(`❌ Usage: ${prefix}poll Sawal | Option1 | Option2 | Option3\n(ya) ${prefix}npoll Sawal;Op1,Op2,Op3`);
      }
      if (options.length > 12) return reply('❌ Zyada se zyada 12 options.');
      await sock.sendMessage(from, {
        poll: { name: question.slice(0, 200), values: options.map(o => o.slice(0, 100)), selectableCount: 1 },
      }, { quoted: msg });
      return true;
    }

    // ── KICK BY COUNTRY CODE ──────────────────────────────────────────────
    case 'out': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      const [cc, confirmWord] = text.split(/\s+/);
      if (!cc || !/^\d{1,4}$/.test(cc)) {
        return reply(`❌ Usage: ${prefix}out <country-code> confirm\nMisal: ${prefix}out 91 confirm`);
      }
      const targets = meta.participants.filter(p => {
        if (p.admin) return false;
        if (G.isSelf(sock, p.id)) return false;
        const pn = G.jidNum(p.phoneNumber) || (String(p.id).endsWith('@s.whatsapp.net') ? G.jidNum(p.id) : '');
        return pn.startsWith(cc);
      }).map(p => p.id);
      if (!targets.length) return reply(`ℹ️ +${cc} wale koi members nahi mile.`);
      if ((confirmWord || '').toLowerCase() !== 'confirm') {
        return reply(`⚠️ +${cc} wale ${targets.length} members nikalne hain.\nPakka karna hai to likho: ${prefix}out ${cc} confirm`);
      }
      let removed = 0;
      for (let i = 0; i < targets.length; i += 5) {
        const res = await updateParticipants(sock, from, targets.slice(i, i + 5), 'remove');
        removed += res.ok.length;
        await new Promise(r => setTimeout(r, 1200));
      }
      return reply(`✅ +${cc} wale ${removed}/${targets.length} members nikal diye.`);
    }

    // ── DELETE REPLIED MESSAGE ────────────────────────────────────────────
    case 'del':
    case 'delete': {
      if (!isAdmin) return needAdmin();
      if (!botAdmin) return needBotAdmin();
      if (!ctx?.stanzaId) return reply(`❌ Jis message ko delete karna hai uspar reply karke ${prefix}del likho.`);
      try {
        await sock.sendMessage(from, {
          delete: {
            remoteJid: from,
            fromMe: G.isSelf(sock, ctx.participant),
            id: ctx.stanzaId,
            participant: ctx.participant,
          },
        });
        await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
        return true;
      } catch (e) {
        return reply('❌ Message delete nahi hua: ' + e.message);
      }
    }

    // ── BOT LEAVE ─────────────────────────────────────────────────────────
    case 'leave':
    case 'leavegc':
    case 'leftgc': {
      if (!authorized) return reply('❌ Sirf bot owner yeh command use kar sakta hai.');
      await reply('👋 Group chhod raha hoon...');
      await new Promise(r => setTimeout(r, 1500));
      await sock.groupLeave(from).catch(() => {});
      return true;
    }

    default:
      return false;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
//  MAIN COMMAND HANDLER
// ═════════════════════════════════════════════════════════════════════════════
async function handleCommand(sock, msg, sessionId, botMode, botOwnerJid) {
  try {
    if (!msg.message) return false;

    const from = msg.key.remoteJid;
    if (!from || from === 'status@broadcast') return false;

    const isGroup = from.endsWith('@g.us');
    const m       = unwrapMessage(msg.message);
    const body    = getBody(m);
    const prefix  = config.bot.prefix || '.';
    if (!body.startsWith(prefix)) return false;

    const parts = body.slice(prefix.length).trim().split(/\s+/);
    const cmd   = (parts.shift() || '').toLowerCase();
    if (!cmd) return false;
    const text  = parts.join(' ').trim();

    const ownJid    = G.getSelfJid(sock);
    const fromMe    = !!msg.key.fromMe;
    const senderIds = G.senderJids(msg, ownJid);
    const authorized =
      fromMe ||
      senderIds.some(j => isSuperAdmin(j) || isBotOwner(j, botOwnerJid));

    const reply = async (txt, extra = {}) => {
      await sock.sendMessage(from, { text: FT.stylize(txt), ...extra }, { quoted: msg });
      return true;
    };
    const react = (emoji) => sock.sendMessage(from, { react: { text: emoji, key: msg.key } }).catch(() => {});

    let _meta;
    const getMeta = async () => {
      if (_meta === undefined) _meta = await sock.groupMetadata(from).catch(() => null);
      return _meta;
    };

    // ── GROUP COMMANDS ────────────────────────────────────────────────────
    if (GROUP_CMDS.has(cmd)) {
      return await handleGroup(cmd, {
        sock, msg, from, text, reply, react, prefix, authorized, senderIds, m, getMeta, sessionId,
      });
    }

    // ── PART 1: Islamic / Utilities / Games ──────────────────────────────
    if (P1.COMMANDS.has(cmd)) {
      return await P1.handle(cmd, { sock, msg, from, text, reply, react, prefix, authorized, senderIds, m, sessionId });
    }

    switch (cmd) {
      // ── MENU ────────────────────────────────────────────────────────────
      case 'menu':
      case 'help':
      case 'cmd':
      case 'commands':
        {
          // Menu = ek hi picture + ek hi CAPTION (poora menu). Koi split / dusra menu message nahi.
          // Duplicate guard: same message-id ya same chat mein 4s ke andar dobara menu nahi jata.
          const _mm = (global.__menuSent = global.__menuSent || new Map());
          const _now = Date.now();
          for (const [k, t] of _mm) if (_now - t > 15000) _mm.delete(k);
          const _idKey = `id|${from}|${msg.key && msg.key.id}`;
          const _chatKey = `chat|${from}`;
          if (_mm.has(_idKey) || (_mm.get(_chatKey) && _now - _mm.get(_chatKey) < 4000)) return true;
          _mm.set(_idKey, _now); _mm.set(_chatKey, _now);

          const caption = require('../utils/menuBuilder').buildMenuCaption(prefix, { groupLink: config.owner.groupLink });
          const img = getPic();
          let _sent = false;
          if (img) {
            try { await sock.sendMessage(from, { image: img, caption }, { quoted: msg }); _sent = true; } catch (_) { /* text fallback neeche */ }
          }
          // Sirf tab text bhejo jab image bheji hi na gayi ho (picture missing / send fail)
          if (!_sent) await sock.sendMessage(from, { text: caption }, { quoted: msg }).catch(() => {});
          // Menu ke neeche song (src/assets/menu-song.mp3). File na ho ya send fail ho to menu par asar nahi.
          try {
            const song = fs.readFileSync(path.join(__dirname, '..', 'assets', 'menu-song.mp3'));
            await sock.sendMessage(from, { audio: song, mimetype: 'audio/mpeg', ptt: false }, { quoted: msg });
          } catch (_) { /* song optional */ }
        }
        return true;

      // ── OWNER (sab ke liye) ─────────────────────────────────────────────
      case 'owner':
      case 'creator':
      case 'developer':
      case 'dev': {
        const { name, number, groupLink } = config.owner;
        const pretty = `+${number}`;
        const vcard =
          'BEGIN:VCARD\n' +
          'VERSION:3.0\n' +
          `FN:${name}\n` +
          `ORG:${name};\n` +
          `TEL;type=CELL;type=VOICE;waid=${number}:${pretty}\n` +
          'END:VCARD';
        await sendCard(sock, from,
          `┌─〔 👑 OWNER 〕─⬣\n` +
          `│\n` +
          `│ 👤 Name   : ${name}\n` +
          `│ 📞 Number : ${pretty}\n` +
          `│ 🔗 wa.me/${number}\n` +
          `│\n` +
          `└────────────⬣\n\n` +
          `👥 *Group:* ${groupLink}`,
          msg);
        await sock.sendMessage(from, { contacts: { displayName: name, contacts: [{ vcard }] } }, { quoted: msg });
        return true;
      }

      // ── SETTINGS ────────────────────────────────────────────────────────
      case 'settings':
      case 'setting': {
        const S = global.__getSettings ? global.__getSettings(sessionId) : null;
        if (!S) return await reply('❌ Settings load nahi hui.');
        const on = (v) => (v ? '🟢 ON' : '🔴 OFF');
        return await reply(
          `⚙️ *SETTINGS*\n\n` +
          `👁️ Auto status view + react : ${on(S.statusSeen)}   (${prefix}status on/off)\n` +
          `🗑️ Anti-delete (owner inbox) : ${on(S.antiDelete)}   (${prefix}antidel on/off)\n` +
          `🔓 View-once capture         : ${on(S.viewOnce)}   (${prefix}vonce on/off)\n` +
          `😂 Auto react (har msg)       : ${on(S.autoReact)}   (${prefix}autoreact on/off)\n` +
          (isGroup ? `🔗 Anti-link (is group)       : ${on((S.antiLinkGroups || []).includes(from))}   (${prefix}antilink on/off)\n` : '') +
          `\nMode: ${String(botMode || 'public').toUpperCase()}`
        );
      }

      case 'status':
      case 'antidel':
      case 'autoreact':
      case 'vonce': {
        if (!authorized) return await reply('❌ Sirf bot owner.');
        const S = global.__getSettings ? global.__getSettings(sessionId) : null;
        if (!S) return await reply('❌ Settings load nahi hui.');
        const key  = { status: 'statusSeen', antidel: 'antiDelete', vonce: 'viewOnce', autoreact: 'autoReact' }[cmd];
        const next = parseSwitch(text.split(/\s+/)[0], S[key]);
        if (next === null) return await reply(`❌ Usage: ${prefix}${cmd} on  ya  ${prefix}${cmd} off`);
        S[key] = next;
        persistSettings(sessionId);
        return await reply(`${next ? '🟢 ON' : '🔴 OFF'} — ${cmd}`);
      }

      case 'antilink': {
        if (!isGroup) return await reply('❌ Yeh command sirf group mein chalti hai.');
        const meta = await getMeta();
        if (!meta) return await reply('❌ Group ki info nahi mil saki.');
        if (!(authorized || G.isAdminOf(meta, senderIds))) return await reply('❌ Sirf group admin.');
        const S = global.__getSettings ? global.__getSettings(sessionId) : null;
        if (!S) return await reply('❌ Settings load nahi hui.');
        if (!Array.isArray(S.antiLinkGroups)) S.antiLinkGroups = [];
        const current = S.antiLinkGroups.includes(from);
        const next = parseSwitch(text.split(/\s+/)[0], current);
        if (next === null) return await reply(`❌ Usage: ${prefix}antilink on  ya  ${prefix}antilink off`);
        S.antiLinkGroups = next
          ? [...new Set([...S.antiLinkGroups, from])]
          : S.antiLinkGroups.filter(g => g !== from);
        persistSettings(sessionId);
        const warn = G.isBotAdmin(sock, meta) ? '' : '\n⚠️ Bot abhi admin nahi hai — link delete karne ke liye bot ko admin banao.';
        return await reply(`${next ? '🟢 Anti-link ON' : '🔴 Anti-link OFF'} is group ke liye.${warn}`);
      }

      // ── SAVE (status / media → owner inbox) ─────────────────────────────
      case 'save':
      case 'send':
      case 'sendme': {
        if (!authorized) return await reply('❌ Sirf bot owner.');
        const ctx = getContext(m);
        const q   = ctx?.quotedMessage ? unwrapMessage(ctx.quotedMessage) : null;
        const inbox = ownJid || botOwnerJid;
        if (!q || !inbox) {
          return await reply(`❌ Kisi status ya media par reply karke ${prefix}save likho.`);
        }

        const mediaType = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage']
          .find(t => q[t]);
        const quotedText = q.conversation || q.extendedTextMessage?.text || '';
        const isStatus   = ctx.remoteJid === 'status@broadcast';
        const who        = ctx.participant ? `+${G.jidNum(ctx.participant)}` : 'unknown';
        const label      = `✅ ${isStatus ? 'Status' : 'Media'} saved\n👤 ${who}`;

        const cleanup = async () => {
          // DM mein ".save" ka reply status wale ko dikh jata hai — usay hata do.
          if (!isGroup && fromMe) await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
          else await react('✅');
        };

        try {
          if (!mediaType && quotedText) {
            await sock.sendMessage(inbox, { text: `${label}\n\n${quotedText}` });
            await cleanup();
            return true;
          }
          if (!mediaType) {
            await sock.sendMessage(inbox, { text: '❌ Save nahi ho saka: sirf photo, video, audio, sticker, document ya text support hai.' });
            return true;
          }

          const { downloadMediaMessage } = await getBaileys();
          const buf = await downloadMediaMessage(
            {
              key: { remoteJid: from, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
              message: q,
            },
            'buffer',
            {},
            { logger: NOOP_LOGGER, reuploadRequest: sock.updateMediaMessage }
          );
          if (!buf || !buf.length) throw new Error('media download khali aaya (shayad expire ho gaya)');

          const node = q[mediaType];
          if (mediaType === 'imageMessage') {
            await sock.sendMessage(inbox, { image: buf, caption: `${label}${node.caption ? `\n\n${node.caption}` : ''}` });
          } else if (mediaType === 'videoMessage') {
            await sock.sendMessage(inbox, { video: buf, mimetype: node.mimetype || 'video/mp4', caption: `${label}${node.caption ? `\n\n${node.caption}` : ''}` });
          } else if (mediaType === 'audioMessage') {
            await sock.sendMessage(inbox, { audio: buf, mimetype: node.mimetype || 'audio/mpeg', ptt: !!node.ptt });
            await sock.sendMessage(inbox, { text: label });
          } else if (mediaType === 'stickerMessage') {
            await sock.sendMessage(inbox, { sticker: buf });
            await sock.sendMessage(inbox, { text: label });
          } else {
            await sock.sendMessage(inbox, { document: buf, mimetype: node.mimetype || 'application/octet-stream', fileName: node.fileName || 'saved_file', caption: label });
          }
          await cleanup();
          return true;
        } catch (e) {
          logger.error('[Save] failed:', e.message);
          await sock.sendMessage(inbox, { text: `❌ Save fail hua: ${e.message}` }).catch(() => {});
          return true;
        }
      }

      // ── TIKTOK ──────────────────────────────────────────────────────────
      case 't': {
        const url = (text.match(/https?:\/\/\S+/) || [])[0];
        if (!url || !/(^|\.)tiktok\.com$/i.test(hostOf(url))) {
          return await reply(`❌ *Link darust nahi*\n\nIstemal: ${prefix}t <TikTok link>`);
        }
        await react('⏳');
        // Pehle free tikwm, na chale to RapidAPI no-watermark backup
        let result = await downloadTikTok(url);
        if (!result?.videoUrl) result = await downloadTikTokNoWm(url);
        if (!result?.videoUrl) {
          await react('❌');
          return await reply('❌ *Download nahi hua*\n\nLink sahi aur public hona chahiye. Thori der baad dobara try karein.');
        }
        const caption = `🎬 ${(result.title || 'TikTok').slice(0, 120)}\n👤 ${FT.boldify('Author')}: ${result.author || 'Unknown'}\n✅ ${FT.boldify('Download mukammal')}` + BRAND_FOOT;
        try {
          await sock.sendMessage(from, { video: { url: result.videoUrl }, caption }, { quoted: msg });
        } catch (_) {
          try {
            const buf = await fetchBuffer(result.videoUrl);
            await sock.sendMessage(from, { video: buf, caption }, { quoted: msg });
          } catch (e2) {
            logger.error('[TikTok] send failed:', e2.message);
            await react('❌');
            return await reply('❌ Video bhejne mein masla aaya. Thori der baad dobara try karo.');
          }
        }
        await react('✅');
        return true;
      }

      // ── SONG / MP3 ──────────────────────────────────────────────────────
      case 'song':
      case 'mp3':
      case 'ytmp3':
      case 'play':
      case 'yt':
      case 'y': {
        if (!text) return await reply(`❌ Usage: ${prefix}song <gaane ka naam>\nya ${prefix}song <YouTube link>`);
        await react('⏳');

        let videoUrl = null;
        let title    = '';
        const link   = (text.match(/https?:\/\/\S+/) || [])[0];

        if (link) {
          const id = extractYouTubeId(link);
          if (!id) { await react('❌'); return await reply('❌ Yeh YouTube link nahi lagta.'); }
          videoUrl = `https://www.youtube.com/watch?v=${id}`;
        } else {
          const found = await searchYouTube(text);
          if (found.error === 'SEARCH_UNAVAILABLE') {
            await react('❌');
            return await reply(`❌ Naam se search abhi available nahi. YouTube link do: ${prefix}song <link>`);
          }
          if (found.error) {
            await react('❌');
            return await reply('❌ Koi gaana nahi mila (ya 20 minute se lamba hai). Naam thora aur saaf likho.');
          }
          videoUrl = found.url;
          title    = found.title;
        }

        const result = await downloadYouTubeMP3(videoUrl);
        const dl = pickDownloadUrl(result);
        if (!dl) {
          await react('❌');
          return await reply('❌ MP3 link nahi mila. Thori der baad dobara try karo.');
        }

        const fileName = `${(title || 'song').replace(/[^\w\s-]/g, '').trim().slice(0, 60) || 'song'}.mp3`;
        try {
          await sock.sendMessage(from, { audio: { url: dl }, mimetype: 'audio/mpeg', fileName }, { quoted: msg });
        } catch (_) {
          try {
            const buf = await fetchBuffer(dl);
            await sock.sendMessage(from, { audio: buf, mimetype: 'audio/mpeg', fileName }, { quoted: msg });
          } catch (e2) {
            logger.error('[Song] send failed:', e2.message);
            await react('❌');
            return await reply('❌ MP3 tayyar nahi hua. 30 second baad dobara try karo.');
          }
        }
        if (title) await sock.sendMessage(from, { text: `🎵 ${title}\n✅ ${FT.boldify('Download mukammal')}` + BRAND_FOOT }, { quoted: msg }).catch(() => {});
        await react('✅');
        return true;
      }

      // ── NEW GROUP (owner) ───────────────────────────────────────────────
      case 'newgc': {
        if (!authorized) return await reply('❌ Sirf bot owner.');
        if (!text.includes(';')) {
          return await reply(`❌ Usage: ${prefix}newgc Group Name;923001234567,923007654321`);
        }
        const [name, numsStr] = text.split(';').map(s => s.trim());
        const nums = (numsStr || '').split(',').map(n => n.replace(/\D/g, '')).filter(n => n.length >= 7);
        if (!name || !nums.length) return await reply('❌ Naam aur kam az kam ek number do.');
        try {
          const group = await sock.groupCreate(name.slice(0, 100), nums.map(n => `${n}@s.whatsapp.net`));
          const code  = await sock.groupInviteCode(group.id).catch(() => null);
          return await reply(`✅ Group ban gaya: *${name}*\n👥 Members: ${nums.length}${code ? `\n🔗 https://chat.whatsapp.com/${code}` : ''}`);
        } catch (e) {
          return await reply('❌ Group nahi bana: ' + e.message);
        }
      }

      default:
        return false;
    }
  } catch (err) {
    logger.error('[Commands] handleCommand error:', err.message);
    return false;
  }
}

module.exports = { handleCommand };
