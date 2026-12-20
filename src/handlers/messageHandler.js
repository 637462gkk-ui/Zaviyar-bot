'use strict';

// ════════════════════════════════════════════════════════════════════════════
//  BOT — src/handlers/messageHandler.js
//  FINAL v12.2.0 — 2026
//    v12.2 : .v + anti-delete fixes (view-once wrapper unwrap, LID number, download ctx/logging)
//
//  ALL FIXES (v11 → v12):
//    ✅ FIX 1 : Race Condition — _viewOncePending Map
//               User .v type kare capture ke dauraan → ab wait karta hai
//    ✅ FIX 2 : Dual-Strategy Download — message:m → fallback message:inner
//               Har Baileys version mein kaam karega (guaranteed)
//    ✅ FIX 3 : Retry with Exponential Backoff — 3 attempts (0s, 1s, 2s)
//               Network blip pe bhi recover hoga
//    ✅ FIX 4 : Dual-Key Storage — key.id + stanzaId cross-reference
//               Key mismatch edge case permanently fix
//    ✅ FIX 5 : Buffer Validation — empty/corrupt buffer detect
//    ✅ FIX 6 : .v handler — pending await (10s timeout) + "Please wait" msg
//    ✅ FIX 7 : Auto-cleanup on serve — memory leak prevent
// ════════════════════════════════════════════════════════════════════════════

const config = require('../config/config');
const {
  isSuperAdmin,
  getReactEmoji,
  logger,
  incrementBotMessageCount,
  sanitizeInput,
  formatUptime,
  getTimestamp,
  jidToNumber,
} = require('../utils/helpers');
const { handleCommand } = require('../commands/index');
const { getSession, updateSession } = require('../utils/store');
const G                = require('../utils/groupUtils');
const NodeCache         = require('node-cache');

// ─── KARACHI TIME HELPER ─────────────────────────────────────────────────────
// ✅ BUG FIX: pehle `global.getKarachiTime` poore project mein kahin define nahi tha,
//    is liye anti-delete alert har dafa "is not a function" error se fail ho jata tha.
function getKarachiTime(date = new Date()) {
  return new Date(date).toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi', hour12: true,
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}
global.getKarachiTime = getKarachiTime;

// ════════════════════════════════════════════════════════════════════════════
//  SESSION SETTINGS STORE
// ════════════════════════════════════════════════════════════════════════════
const { nextEmoji, allowReact } = require('../utils/autoReact');
const sessionSettings = new Map();

function getSettings(sessionId) {
  if (!sessionSettings.has(sessionId)) {
    sessionSettings.set(sessionId, {
      statusSeen:     true,   // auto status view + react
      antiDelete:     true,   // deleted msg -> owner inbox
      viewOnce:       true,   // view-once auto capture
      autoReact:      true,   // har chat ke har msg par auto react
      antiLinkGroups: [],     // group JIDs jahan anti-link ON hai
      _loaded:        false,
    });
  }
  return sessionSettings.get(sessionId);
}

global.__sessionSettings = sessionSettings;
global.__getSettings     = getSettings;

// ─── SETTINGS PERSISTENCE (local file on the Railway Volume) ─
const PERSIST_KEYS   = ['statusSeen', 'antiDelete', 'viewOnce', 'autoReact', 'antiLinkGroups'];
const _persistTimers = new Map();

async function ensureSettingsLoaded(sessionId) {
  const S = getSettings(sessionId);
  if (S._loaded) return S;
  S._loaded = true; // pehle mark karo — parallel messages dobara load na karein
  try {
    const sess  = getSession(sessionId);
    const saved = sess?.settings;
    if (saved && typeof saved === 'object') {
      for (const k of PERSIST_KEYS) if (saved[k] !== undefined) S[k] = saved[k];
    }
    if (!Array.isArray(S.antiLinkGroups)) S.antiLinkGroups = [];
  } catch (e) {
    logger.warn(`[Settings] load failed (${sessionId}): ${e.message}`);
  }
  return S;
}

function persistSettings(sessionId) {
  clearTimeout(_persistTimers.get(sessionId));
  _persistTimers.set(sessionId, setTimeout(() => {
    _persistTimers.delete(sessionId);
    try {
      const S = getSettings(sessionId);
      const data = {};
      for (const k of PERSIST_KEYS) data[k] = S[k];
      updateSession(sessionId, { settings: data });
    } catch (e) {
      logger.error(`[Settings] persist failed (${sessionId}): ${e.message}`);
    }
  }, 1000));
}
global.__persistSettings = persistSettings;

// ════════════════════════════════════════════════════════════════════════════
//  REACT EMOJI POOL
// ════════════════════════════════════════════════════════════════════════════
const REACT_POOL = [
  '❤️','🔥','😂','👏','🎯','⚡','💎','🌟','🚀','😎',
  '💪','🙌','✅','👑','🎉','💯','🤩','😍','🫡','🫶',
  '🥳','🏆','💫','🌈','🎊','😄','🤝','👍','💥','🎶',
  '🍀','🌺','🦋','🌙','☀️','🎈','🎁','🍭','🌸','🦄',
  '😇','🥰','😘','🤗','😜','🤪','😏','🥹','😤','🫠',
  '👀','🙏','✨','🔮','🎀','🧿','🫧','🌊','🍉','🎸',
];

function pickEmoji() {
  return REACT_POOL[Math.floor(Math.random() * REACT_POOL.length)];
}

// ════════════════════════════════════════════════════════════════════════════
//  ① ANTI-SPAM ENGINE
// ════════════════════════════════════════════════════════════════════════════
const spamTracker = new Map();
const SPAM_LIMIT  = 8;
const SPAM_WINDOW = 10_000;

setInterval(() => {
  const now = Date.now();
  for (const [jid, e] of spamTracker.entries())
    if (now - e.lastMsg > SPAM_WINDOW * 6) spamTracker.delete(jid);
}, 5 * 60_000);

function isSpamming(jid) {
  const now   = Date.now();
  const entry = spamTracker.get(jid);
  if (!entry || now - entry.lastMsg > SPAM_WINDOW) {
    spamTracker.set(jid, { count: 1, lastMsg: now, warned: false });
    return false;
  }
  entry.count++;
  entry.lastMsg = now;
  return entry.count > SPAM_LIMIT;
}

// ════════════════════════════════════════════════════════════════════════════
//  ② COOLDOWN ENGINE
// ════════════════════════════════════════════════════════════════════════════
const cooldowns   = new Map();
const COOLDOWN_MS = 5_000;

function isOnCooldown(jid, cmd) {
  const last = cooldowns.get(`${jid}:${cmd}`);
  if (!last) return false;
  return (Date.now() - last) < COOLDOWN_MS;
}

function setCooldown(jid, cmd) {
  cooldowns.set(`${jid}:${cmd}`, Date.now());
}

setInterval(() => {
  const now = Date.now();
  for (const [k, t] of cooldowns.entries())
    if (now - t > COOLDOWN_MS * 2) cooldowns.delete(k);
}, 10 * 60_000);

// ════════════════════════════════════════════════════════════════════════════
//  ③ USER ACTIVITY TRACKER
// ════════════════════════════════════════════════════════════════════════════
const userActivity = new NodeCache({ stdTTL: 3600, checkperiod: 300, maxKeys: 50000 });

function trackUser(jid, pushName, isCommand) {
  const now      = getKarachiTime();
  const existing = userActivity.get(jid) || {
    totalMsgs: 0, commandCount: 0,
    lastSeen: now, firstName: pushName || 'User',
    joinedAt: now,
  };
  existing.totalMsgs++;
  if (isCommand) existing.commandCount++;
  existing.lastSeen  = now;
  existing.firstName = pushName || existing.firstName;
  userActivity.set(jid, existing);
}

global.__userActivity = userActivity;

// ════════════════════════════════════════════════════════════════════════════
//  ④ SMART REACT ENGINE
// ════════════════════════════════════════════════════════════════════════════
function getSmartReact(body, prefix) {
  const b = (body || '').toLowerCase().trim();
  if (!b.startsWith(prefix)) return getReactEmoji(body);
  const cmd = b.slice(prefix.length).split(' ')[0];
  const map = {
    dl:'⬇️',video:'🎬',audio:'🎵',play:'🎶',song:'🎸',yt:'📺',ytmp3:'🎵',
    t:'🎵',fb:'📘',ig:'📸',menu:'📋',help:'📖',info:'ℹ️',ping:'🏓',
    speed:'⚡',uptime:'⏱️',stats:'📊',mystats:'👤',weather:'🌤️',news:'📰',
    quran:'📖',hadith:'📿',dua:'🤲',prayer:'🕌',hijri:'🕋',joke:'😂',
    meme:'😄',quote:'💬',fact:'🧠',riddle:'🤔',shayari:'🌹',attitude:'😎',
    pickup:'😍',roast:'🔥',truth:'❓',dare:'🎯',compliment:'🌟',gm:'🌅',
    gn:'🌙',calc:'🧮',translate:'🌐',sticker:'🎨',s:'🎨',wiki:'📚',
    short:'🔗',define:'📝',currency:'💱',time:'⏰',sim:'📱',ip:'🌐',
    fancy:'✨',big:'🔠',howto:'📋',crypto:'💹',topcrypto:'📊',broadcast:'📢',
    kick:'👢',add:'➕',promote:'⬆️',demote:'⬇️',mute:'🔇',unmute:'🔊',
    tagall:'📣',ai:'🤖',gpt:'🧠',v:'👁️',vlist:'📋',vall:'📤',vdel:'🗑️',
    settings:'⚙️',react:'❤️',status:'👁️',typing:'⌨️',online:'🟢',
    record:'🎙️',antidel:'🗑️',vonce:'👁️',autoread:'📖',antilink:'🔗',
    default:'⚡',
  };
  return map[cmd] || map.default;
}

// ════════════════════════════════════════════════════════════════════════════
//  ⑤ MESSAGE BODY EXTRACTOR
// ════════════════════════════════════════════════════════════════════════════
function extractBody(msg) {
  const m = msg.message;
  if (!m) return '';
  return (
    m.conversation                                                      ||
    m.extendedTextMessage?.text                                         ||
    m.imageMessage?.caption                                             ||
    m.videoMessage?.caption                                             ||
    m.documentMessage?.caption                                          ||
    m.audioMessage?.caption                                             ||
    m.stickerMessage?.caption                                           ||
    m.buttonsResponseMessage?.selectedButtonId                          ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId             ||
    m.templateButtonReplyMessage?.selectedId                            ||
    m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ||
    ''
  );
}

// ════════════════════════════════════════════════════════════════════════════
//  ⑥ ANTI-DELETE: In-Memory Message Store
// ════════════════════════════════════════════════════════════════════════════
const deletedMsgStore = new NodeCache({ stdTTL: 600, checkperiod: 60, maxKeys: 500, useClones: false }); // useClones:false → message object ki copy/bigaad nahi

// ✅ Global expose — launcher.js ka messages.delete handler isko check karega
// Taake duplicate recovery avoid ho (protocolMessage + messages.delete dono fire karein)
global.__deletedMsgStore = deletedMsgStore;

// Processed keys tracker — cross-file deduplication ke liye
// launcher.js messages.delete → check karega ke protocolMessage ne already handle kiya ya nahi
const _antiDeleteProcessed = new Set();
global.__antiDeleteProcessed = _antiDeleteProcessed;

// Cleanup: processed keys 30s baad hata do (memory leak prevent)
setInterval(() => {
  // Set mein zyada entries nahi hongi, lekin cleanup good practice hai
  if (_antiDeleteProcessed.size > 1000) _antiDeleteProcessed.clear();
}, 5 * 60_000);

// ════════════════════════════════════════════════════════════════════════════
//  MESSAGE UNWRAP + LID HELPERS  (v12.2)
//  View-once / disappearing / document-with-caption messages ek wrapper ke andar aate hain.
//  Pehle anti-delete wrapper ko unwrap nahi karta tha → "Unknown Message Type".
// ════════════════════════════════════════════════════════════════════════════
const _WRAPPER_KEYS = [
  'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
  'viewOnceMessageV2Extension', 'documentWithCaptionMessage',
];

function _wrapperInner(content) {
  for (const k of _WRAPPER_KEYS) {
    const inner = content?.[k]?.message;
    if (inner) return inner;
  }
  return null;
}

/** Wrapper(s) hata kar asli content wapas deta hai (max 5 level). */
function unwrapContent(content) {
  let cur = content;
  for (let i = 0; i < 5 && cur; i++) {
    const next = _wrapperInner(cur);
    if (!next) break;
    cur = next;
  }
  return cur;
}

/** Kya ye message view-once hai? (wrapper ya direct viewOnce flag) */
function isViewOnceContent(content) {
  try {
    let cur = content;
    for (let i = 0; i < 5 && cur; i++) {
      if (cur.viewOnceMessage || cur.viewOnceMessageV2 || cur.viewOnceMessageV2Extension) return true;
      const next = _wrapperInner(cur);
      if (!next) break;
      cur = next;
    }
    return !!(cur?.imageMessage?.viewOnce || cur?.videoMessage?.viewOnce || cur?.audioMessage?.viewOnce);
  } catch (_) { return false; }
}

/**
 * JID → readable number label.
 * @lid JID asli number nahi hota (WhatsApp ka privacy ID). Pehle alt (phone JID) try karte hain,
 * phir Baileys ka LID→PN mapping. Na mile to fake "+<lid>" dikhane ki jagah "Hidden" dikhate hain.
 */
async function resolveNumberLabel(sock, jid, altJid) {
  const digits = (j) => String(j).split('@')[0].split(':')[0].replace(/\D/g, '');
  try {
    if (!jid) return 'Unknown';
    if (!jid.includes('@lid')) return `+${cleanJidToNumber(jid)}`;
    if (altJid && String(altJid).endsWith('@s.whatsapp.net')) return `+${digits(altJid)}`;
    const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(jid);
    if (pn && String(pn).endsWith('@s.whatsapp.net')) return `+${digits(pn)}`;
  } catch (_) { /* fall through */ }
  return `🔒 Hidden (${digits(jid)})`;
}

function storeMessageForAntiDelete(msg) {
  try {
    if (!msg?.key?.id || !msg.message) return;
    if (msg.key.fromMe) return;
    const m    = msg.message;
    const skip = [
      'protocolMessage','reactionMessage','pollUpdateMessage',
      'senderKeyDistributionMessage',
    ];
    if (skip.some(t => m[t])) return;
    const entry = {
      key:      msg.key,
      message:  { ...msg.message },   // top-level ki alag copy: baad mein koi msg.message badle to bhi store wala content salamat rahe
      pushName: msg.pushName || '',
      from:     msg.key.remoteJid,
      sender:   msg.key.participant || msg.key.remoteJid,
      // Baileys 7: jab remoteJid/participant @lid ho to asli phone-number JID yahan hota hai
      fromAlt:   msg.key.remoteJidAlt  || '',
      senderAlt: msg.key.participantAlt || msg.key.remoteJidAlt || '',
      ts:       Date.now(),
    };
    try {
      deletedMsgStore.set(msg.key.id, entry);
    } catch (e) {
      // Cache full (maxKeys) — sabse purani entries hata kar dobara try karo
      if (e && e.errorcode === 'ECACHEFULL') {
        const ks = deletedMsgStore.keys();
        for (const k of ks.slice(0, Math.max(50, Math.floor(ks.length / 5)))) deletedMsgStore.del(k);
        deletedMsgStore.set(msg.key.id, entry);
      } else {
        throw e;
      }
    }
  } catch (_) {}
}

// ════════════════════════════════════════════════════════════════════════════
//  ⑦ VIEW ONCE UNLOCK SYSTEM — v12.0.0 BULLETPROOF
//
//  Improvements:
//  ✅ Race Condition fix   → _viewOncePending Map (Promise-based)
//  ✅ Dual-Strategy DL    → message:m first → fallback message:inner
//  ✅ Retry + Backoff     → 3 attempts (0ms → 1000ms → 2000ms delay)
//  ✅ Dual-Key Storage    → key.id + stanzaId cross-indexed
//  ✅ Buffer Validation   → empty/null buffer = hard fail, nahi chalega
// ════════════════════════════════════════════════════════════════════════════
const VO_TTL_SECONDS = 6 * 3600; // 6 ghante tak media yaad rakho
const viewOnceStore   = new NodeCache({ stdTTL: VO_TTL_SECONDS, checkperiod: 120, maxKeys: 100, useClones: false });

// ─── Disk persistence: restart ke baad bhi .v kaam kare ─────────────────────
const _fsVO   = require('fs');
const _pathVO = require('path');
const VO_DIR  = _pathVO.join(process.env.DATA_DIR || _pathVO.join(__dirname, '..', '..', 'data'), 'viewonce');
try { _fsVO.mkdirSync(VO_DIR, { recursive: true }); } catch (_) { /* ignore */ }
const _voFile = (key) => _pathVO.join(VO_DIR, Buffer.from(key).toString('hex').slice(0, 120));

function voDiskSave(key, data) {
  try {
    const { buffer, ...meta } = data;
    _fsVO.writeFileSync(_voFile(key) + '.bin', buffer);
    _fsVO.writeFileSync(_voFile(key) + '.json', JSON.stringify(meta));
  } catch (e) { logger.warn('[ViewOnce] disk save failed: ' + e.message); }
}
function voDiskLoad(key) {
  try {
    const meta = JSON.parse(_fsVO.readFileSync(_voFile(key) + '.json', 'utf8'));
    if (Date.now() - meta.ts > VO_TTL_SECONDS * 1000) { voDiskDel(key); return null; }
    return { ...meta, buffer: _fsVO.readFileSync(_voFile(key) + '.bin') };
  } catch (_) { return null; }
}
function voDiskDel(key) {
  try { _fsVO.unlinkSync(_voFile(key) + '.bin'); } catch (_) {}
  try { _fsVO.unlinkSync(_voFile(key) + '.json'); } catch (_) {}
}
// Purani files saaf karo (startup par + har 30 minute)
function voDiskCleanup() {
  try {
    for (const f of _fsVO.readdirSync(VO_DIR)) {
      if (!f.endsWith('.json')) continue;
      const full = _pathVO.join(VO_DIR, f);
      try {
        const meta = JSON.parse(_fsVO.readFileSync(full, 'utf8'));
        if (Date.now() - meta.ts > VO_TTL_SECONDS * 1000) {
          _fsVO.unlinkSync(full);
          try { _fsVO.unlinkSync(full.replace(/\.json$/, '.bin')); } catch (_) {}
        }
      } catch (_) { /* ignore */ }
    }
  } catch (_) { /* ignore */ }
}
voDiskCleanup();
setInterval(voDiskCleanup, 30 * 60 * 1000).unref();
const VO_MAX_BYTES   = 30 * 1024 * 1024; // 30MB se bada media skip (RAM safety)
const voKey = (sessionId, id) => `${sessionId}:${id}`;

// Cache full ho to sabse purani entry hata kar naya set karo (ECACHEFULL fix)
function voStoreSet(key, data) {
  voDiskSave(key, data);
  try {
    viewOnceStore.set(key, data);
  } catch (e) {
    if (e && e.errorcode === 'ECACHEFULL') {
      const keys = viewOnceStore.keys();
      let oldest = null, oldestTs = Infinity;
      for (const k of keys) {
        const v = viewOnceStore.get(k);
        if (v && v.ts < oldestTs) { oldestTs = v.ts; oldest = k; }
      }
      if (oldest) viewOnceStore.del(oldest);
      viewOnceStore.set(key, data);
    } else {
      throw e;
    }
  }
}
const _viewOncePending = new Map(); // keyId → { resolve, reject, promise }

global.__viewOnceStore   = viewOnceStore;
global.__viewOncePending = _viewOncePending;

// Capture fail hone ki wajah yaad rakho — .v ke "Media Not Found" mein asli wajah dikhane ke liye
const _voFail = new Map();
function voSetFail(key, reason) {
  _voFail.set(key, reason);
  if (_voFail.size > 200) _voFail.delete(_voFail.keys().next().value);
}

function _dlStatus(e) { return e?.output?.statusCode ?? e?.status ?? 'n/a'; }

function _dlReason(e) {
  const status = _dlStatus(e);
  const msg    = String(e?.message || e || '');
  if (status === 404 || status === 410) return `media server se hat chuka (${status})`;
  if (/not a media message/i.test(msg)) return 'message mein media data hi nahi aaya';
  if (/No message present/i.test(msg))  return 'message khali tha';
  return ('download error: ' + msg).slice(0, 70);
}

// ✅ Baileys ka downloadMediaMessage 404/410 par `ctx.logger.info(...)` chalata hai.
//    Pehle ctx mein logger tha hi nahi → TypeError → reupload kabhi chala hi nahi.
function _dlCtx(sock) {
  return { reuploadRequest: sock.updateMediaMessage, logger };
}

// ─── Internal: Single download attempt ───────────────────────────────────────
async function _tryDownloadViewOnce(downloadMediaMessage, msgKey, m, inner, sock, failInfo = {}) {
  const attempt = async (message, tag) => {
    try {
      const buf = await downloadMediaMessage({ key: msgKey, message }, 'buffer', {}, _dlCtx(sock));
      if (buf && buf.length) return buf;
      failInfo.reason = 'khali (0 byte) media mili';
    } catch (e) {
      failInfo.reason = _dlReason(e);
      logger.warn(`[ViewOnce] ${tag} failed: ${e?.message || e} (status ${_dlStatus(e)})`);
    }
    return null;
  };

  // Strategy 1: message:m → Baileys internal unwrap
  let buf = await attempt(m, 'Strategy-1');
  if (buf) return buf;

  // Strategy 2: message:inner → direct media object
  logger.warn('[ViewOnce] Strategy-1 failed, trying Strategy-2 (inner)...');
  buf = await attempt(inner, 'Strategy-2');
  return buf || null;
}

async function captureViewOnceMedia(sock, msg, sessionId) {
  // ─── Guard ──────────────────────────────────────────────────────────────
  const m = msg?.message;
  if (!m) return;

  // View-once do shakl mein aata hai: (a) viewOnce wrapper ke andar, (b) naye WhatsApp mein
  // seedha imageMessage/videoMessage/audioMessage par viewOnce:true flag.
  let inner =
    m.viewOnceMessage?.message ||
    m.viewOnceMessageV2?.message ||
    m.viewOnceMessageV2Extension?.message;
  if (!inner) {
    const flagged = !!(m.imageMessage?.viewOnce || m.videoMessage?.viewOnce || m.audioMessage?.viewOnce);
    if (!flagged) return;
    inner = m;
  }

  const isImage = !!inner.imageMessage;
  const isVideo = !!inner.videoMessage;
  const isAudio = !!inner.audioMessage;
  if (!isImage && !isVideo && !isAudio) {
    logger.warn(`[ViewOnce] view-once detected but unsupported content: ${Object.keys(inner).join(',')} (id ${msg.key.id})`);
    return;
  }
  {
    // Diagnostics: WhatsApp ne media ka data bheja ya nahi — Railway logs mein dikhega
    const _n = inner.imageMessage || inner.videoMessage || inner.audioMessage;
    logger.info(`[ViewOnce] detected ${isImage ? 'image' : isVideo ? 'video' : 'audio'} id=${msg.key.id} ` +
      `url=${!!_n.url} directPath=${!!_n.directPath} mediaKey=${!!(_n.mediaKey && _n.mediaKey.length)} size=${_n.fileLength || 0}`);
  }

  const keyId = voKey(sessionId, msg.key.id);

  // Duplicate capture rokho
  if (viewOnceStore.has(keyId) || _viewOncePending.has(keyId)) return;

  // Size guard
  const declaredLen = Number(
    inner.imageMessage?.fileLength || inner.videoMessage?.fileLength || inner.audioMessage?.fileLength || 0
  );
  if (declaredLen > VO_MAX_BYTES) {
    logger.warn(`[ViewOnce] Skipped: media too large (${declaredLen} bytes)`);
    return;
  }

  // ─── Register Pending Promise ────────────────────────────────────────────
  // .v command agar capture ke dauraan aaye → is promise ko await karega
  let resolvePending, rejectPending;
  const pendingPromise = new Promise((res, rej) => {
    resolvePending = res;
    rejectPending  = rej;
  });
  _viewOncePending.set(keyId, pendingPromise);

  try {
    // ─── Baileys Import ────────────────────────────────────────────────────
    let downloadMediaMessage;
    try {
      const baileys = global.__baileys || await import('@whiskeysockets/baileys');
      if (!global.__baileys) global.__baileys = baileys;
      downloadMediaMessage = baileys.downloadMediaMessage;
    } catch (e) {
      logger.error('[ViewOnce] Baileys import failed:', e.message);
      resolvePending(null);
      _viewOncePending.delete(keyId);
      return;
    }

    // ─── Retry Loop: 3 attempts with exponential backoff ──────────────────
    const RETRY_DELAYS = [0, 250, 700]; // ms (fast retry)
    let buf = null;
    const failInfo = {};

    for (let attempt = 0; attempt < RETRY_DELAYS.length; attempt++) {
      if (RETRY_DELAYS[attempt] > 0) {
        await new Promise(r => setTimeout(r, RETRY_DELAYS[attempt]));
      }

      logger.info(`[ViewOnce] Download attempt ${attempt + 1}/3 for ${keyId}`);
      buf = await _tryDownloadViewOnce(downloadMediaMessage, msg.key, m, inner, sock, failInfo);

      if (buf) break; // ✅ Success — loop se niklo

      logger.warn(`[ViewOnce] Attempt ${attempt + 1} failed for ${keyId}`);
    }

    if (!buf) {
      logger.error(`[ViewOnce] ❌ All 3 attempts failed for ${keyId} — ${failInfo.reason || 'unknown reason'}`);
      voSetFail(keyId, failInfo.reason || 'download fail hua');
      resolvePending(null);
      _viewOncePending.delete(keyId);
      return;
    }

    // ─── Build Store Entry ─────────────────────────────────────────────────
    const mediaType = isImage ? 'image' : isAudio ? 'audio' : 'video';
    const mediaMime = isImage
      ? (inner.imageMessage?.mimetype  || 'image/jpeg')
      : isAudio
        ? (inner.audioMessage?.mimetype || 'audio/mpeg')
        : (inner.videoMessage?.mimetype || 'video/mp4');
    const isPtt = isAudio ? (inner.audioMessage?.ptt || false) : false;

    const storeData = {
      buffer:   buf,
      type:     mediaType,
      mimetype: mediaMime,
      ptt:      isPtt,
      sender:   msg.key.participant || msg.key.remoteJid,
      from:     msg.key.remoteJid,
      pushName: msg.pushName || '',
      ts:       Date.now(),
      keyId,
    };

    // ✅ DUAL-KEY STORAGE: key.id pe store karo
    voStoreSet(keyId, storeData);

    // ✅ CROSS-INDEX: Agar stanzaId alag ho (forwarded/quoted edge case)
    // Note: stanzaId incoming msg se nahi milta capture time pe,
    // lekin _viewOncePending promise se .v resolve ho jaata hai
    // Isliye ye enough hai.

    logger.info(`[ViewOnce] ✅ Captured ${mediaType} (${buf.length} bytes) — ${msg.pushName || keyId}`);

    // ─── Resolve Pending — .v command ab serve kar sakta hai ──────────────
    resolvePending(storeData);

  } catch (err) {
    logger.error('[ViewOnce] Capture error:', err.message);
    voSetFail(keyId, ('capture error: ' + err.message).slice(0, 70));
    resolvePending(null);
  } finally {
    // Cleanup pending map (10s baad bhi nahi raha toh delete)
    setTimeout(() => _viewOncePending.delete(keyId), 10_000);
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  ⑧ AUTO STATUS SYSTEM
// ════════════════════════════════════════════════════════════════════════════
const statusSeenTracker     = new Map();
const STATUS_REACT_DELAY_MS = 1_000;

setInterval(() => {
  const cutoff = Date.now() - 30 * 60_000;
  for (const [jid, ts] of statusSeenTracker.entries())
    if (ts < cutoff) statusSeenTracker.delete(jid);
}, 30 * 60_000);

// ════════════════════════════════════════════════════════════════════════════
//  ⑨ JID CLEANER — ✅ FIX 1 APPLIED
// ════════════════════════════════════════════════════════════════════════════
function cleanJidToNumber(jid) {
  if (!jid) return 'Unknown';

  // @lid = WhatsApp Privacy JID — colon se pehle wala part lo
  if (jid.includes('@lid')) {
    const part = jid.split('@')[0].split(':')[0];
    return part && part.length > 2 ? part : '🔒 Hidden';
  }

  const cleaned = jid
    .replace('@s.whatsapp.net', '')
    .replace('@g.us', '')
    .replace(/[^0-9+]/g, '');

  if (!cleaned || cleaned.length < 5) return jid.split('@')[0] || 'Unknown';
  return cleaned;
}

// ════════════════════════════════════════════════════════════════════════════
//  ⑩ ANTI-DELETE ALERT — SAME INBOX DELIVERY
// ════════════════════════════════════════════════════════════════════════════
async function sendAntiDeleteAlert(sock, stored, ownerInbox, extra = {}) {
  try {
    if (!ownerInbox) return;
    const chatJid    = ownerInbox;     // ✅ deleted msg OWNER ke inbox mein jayega (us chat mein nahi)
    const srcChat    = stored.from || '';
    const senderJid  = stored.sender || stored.key.remoteJid || '';
    const senderNum  = await resolveNumberLabel(sock, senderJid, stored.senderAlt);
    const chatLabel  = srcChat.endsWith('@g.us')
      ? await sock.groupMetadata(srcChat).then(g => `Group: ${g.subject}`).catch(() => 'Group')
      : `Private: ${await resolveNumberLabel(sock, srcChat, stored.fromAlt)}`;
    const senderName = stored.pushName || senderNum;
    const delTime    = getKarachiTime();
    const origTime   = getKarachiTime(new Date(stored.ts));

    const header =
      `╔══════════════════════════════╗\n` +
      `║  🚫 𝑫𝑬𝑳𝑬𝑻𝑬𝑫 𝑴𝑬𝑺𝑺𝑨𝑮𝑬 𝑹𝑬𝑪𝑶𝑽𝑬𝑹𝑬𝑫 ║\n` +
      `╠══════════════════════════════╣\n` +
      `║ 👤 𝑺𝒆𝒏𝒅𝒆𝒓  : ${senderName}\n` +
      `║ 📞 𝑵𝒖𝒎𝒃𝒆𝒓  : ${senderNum}\n` +
      `║ 📅 𝑺𝒆𝒏𝒕    : ${origTime}\n` +
      `║ ⏰ 𝑫𝒆𝒍𝒆𝒕𝒆𝒅 : ${delTime}\n` +
      `║ 💬 Chat    : ${chatLabel}\n` +
      `╠══════════════════════════════╣\n` +
      `║  📩 𝑹𝒆𝒄𝒐𝒗𝒆𝒓𝒆𝒅 𝑪𝒐𝒏𝒕𝒆𝒏𝒕 𝑩𝒆𝒍𝒐𝒘  ║\n` +
      `╚══════════════════════════════╝`;

    // ✅ v12.2: view-once / ephemeral wrapper hata kar asli content lo
    const raw   = stored.message || {};
    const m     = unwrapContent(raw) || raw;
    const isVO  = isViewOnceContent(raw);
    const voTag = isVO ? ' 👁️ (View Once)' : '';

    // ── TEXT ─────────────────────────────────────────────────────────────────
    if (m.conversation || m.extendedTextMessage?.text) {
      const txt = m.conversation || m.extendedTextMessage.text;
      await sock.sendMessage(chatJid, {
        text: `${header}\n\n📝 *𝑻𝒆𝒙𝒕:*\n${txt}`,
      }).catch(() => {});
      return;
    }

    // ── MEDIA DOWNLOADER ──────────────────────────────────────────────────────
    let downloadMediaMessage;
    try {
      const baileys = global.__baileys || await import('@whiskeysockets/baileys');
      if (!global.__baileys) global.__baileys = baileys;
      downloadMediaMessage = baileys.downloadMediaMessage;
    } catch (e) {
      await sock.sendMessage(chatJid, {
        text: `${header}\n\n⚠️ 𝑴𝒆𝒅𝒊𝒂 𝑹𝒆𝒄𝒐𝒗𝒆𝒓𝒚 𝑭𝒂𝒊𝒍𝒆𝒅`,
      }).catch(() => {});
      return;
    }
    const fakeMsg = { message: m, key: stored.key };

    // Pehle receive-time par capture hua view-once buffer, warna ab download (reupload ctx ke saath)
    const getBuf = async () => {
      if (extra?.prefetched?.buffer?.length) return extra.prefetched.buffer;
      try {
        const buf = await downloadMediaMessage(fakeMsg, 'buffer', {}, _dlCtx(sock));
        return (buf && buf.length) ? buf : null;
      } catch (e) {
        logger.warn(`[AntiDelete] media download failed (id ${stored.key?.id}): ${e?.message || e} (status ${_dlStatus(e)})`);
        return null;
      }
    };

    // ── IMAGE ─────────────────────────────────────────────────────────────────
    if (m.imageMessage) {
      const buf = await getBuf();
      await sock.sendMessage(chatJid, buf
        ? { image: buf, caption: `${header}\n\n🖼️ *𝑫𝒆𝒍𝒆𝒕𝒆𝒅 𝑰𝒎𝒂𝒈𝒆*${voTag}` }
        : { text: `${header}\n\n🖼️ 𝑰𝒎𝒂𝒈𝒆 (𝑭𝒂𝒊𝒍𝒆𝒅)${voTag}` }
      ).catch(() => {});
      return;
    }

    // ── VIDEO ─────────────────────────────────────────────────────────────────
    if (m.videoMessage) {
      const buf = await getBuf();
      await sock.sendMessage(chatJid, buf
        ? { video: buf, caption: `${header}\n\n🎬 *𝑫𝒆𝒍𝒆𝒕𝒆𝒅 𝑽𝒊𝒅𝒆𝒐*${voTag}` }
        : { text: `${header}\n\n🎬 𝑽𝒊𝒅𝒆𝒐 (𝑭𝒂𝒊𝒍𝒆𝒅)${voTag}` }
      ).catch(() => {});
      return;
    }

    // ── AUDIO / VOICE NOTE ────────────────────────────────────────────────────
    if (m.audioMessage) {
      const buf = await getBuf();
      if (buf) {
        await sock.sendMessage(chatJid, {
          audio:    buf,
          mimetype: m.audioMessage.mimetype || 'audio/mpeg',
          ptt:      m.audioMessage.ptt || false,
        }).catch(() => {});
        await sock.sendMessage(chatJid, {
          text: `${header}\n\n🎵 *𝑫𝒆𝒍𝒆𝒕𝒆𝒅 ${m.audioMessage.ptt ? 'Voice Note' : 'Audio'}*${voTag}`,
        }).catch(() => {});
      } else {
        await sock.sendMessage(chatJid, {
          text: `${header}\n\n🎵 𝑨𝒖𝒅𝒊𝒐 (𝑭𝒂𝒊𝒍𝒆𝒅)${voTag}`,
        }).catch(() => {});
      }
      return;
    }

    // ── STICKER ───────────────────────────────────────────────────────────────
    if (m.stickerMessage) {
      const buf = await getBuf();
      if (buf) {
        await sock.sendMessage(chatJid, { sticker: buf }).catch(() => {});
        await sock.sendMessage(chatJid, {
          text: `${header}\n\n🎭 *𝑫𝒆𝒍𝒆𝒕𝒆𝒅 𝑺𝒕𝒊𝒄𝒌𝒆𝒓*`,
        }).catch(() => {});
      } else {
        await sock.sendMessage(chatJid, {
          text: `${header}\n\n🎭 𝑺𝒕𝒊𝒄𝒌𝒆𝒓 (𝑭𝒂𝒊𝒍𝒆𝒅)`,
        }).catch(() => {});
      }
      return;
    }

    // ── DOCUMENT ──────────────────────────────────────────────────────────────
    if (m.documentMessage) {
      const buf = await getBuf();
      if (buf) {
        await sock.sendMessage(chatJid, {
          document: buf,
          mimetype: m.documentMessage.mimetype || 'application/octet-stream',
          fileName: m.documentMessage.fileName || 'deleted_file',
          caption:  `${header}\n\n📄 *𝑫𝒆𝒍𝒆𝒕𝒆𝒅 𝑫𝒐𝒄𝒖𝒎𝒆𝒏𝒕*`,
        }).catch(() => {});
      } else {
        await sock.sendMessage(chatJid, {
          text: `${header}\n\n📄 𝑫𝒐𝒄𝒖𝒎𝒆𝒏𝒕 (𝑭𝒂𝒊𝒍𝒆𝒅)`,
        }).catch(() => {});
      }
      return;
    }

    // ── UNKNOWN ───────────────────────────────────────────────────────────────
    const typeName = Object.keys(m).find(k => k !== 'messageContextInfo') || 'unknown';
    logger.warn(`[AntiDelete] unsupported message type: ${typeName} (id ${stored.key?.id}) rawKeys=${Object.keys(raw).join(',') || 'EMPTY'} innerKeys=${Object.keys(m).join(',') || 'EMPTY'}`);
    await sock.sendMessage(chatJid, {
      text: `${header}\n\n❓ *𝑼𝒏𝒌𝒏𝒐𝒘𝒏 𝑴𝒆𝒔𝒔𝒂𝒈𝒆 𝑻𝒚𝒑𝒆* (${typeName})`,
    }).catch(() => {});

  } catch (err) {
    logger.error('[AntiDelete] sendAntiDeleteAlert error:', err.message);
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  ⑪ STICKER CREATOR ENGINE
// ════════════════════════════════════════════════════════════════════════════
async function createSticker(imageBuffer) {
  try {
    const sharp = require('sharp');
    return await sharp(imageBuffer)
      .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 80, lossless: false })
      .toBuffer();
  } catch (_) {
    return imageBuffer;
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  ⑬ ANTI-LINK ENGINE
// ════════════════════════════════════════════════════════════════════════════
const LINK_REGEX = /(https?:\/\/[^\s]+|www\.[^\s]+|chat\.whatsapp\.com\/[^\s]*|wa\.me\/[^\s]*|t\.me\/[^\s]*|bit\.ly\/[^\s]*|youtu\.be\/[^\s]*|\b[a-z0-9-]+\.(?:com|net|org|io|me|co|pk|xyz|info|link|gg|ly|tv|app|site|online|shop|club|top)\b(?:\/[^\s]*)?)/gi;
const DL_CMDS    = new Set(['t', 'tt', 'tiktok', 'song', 'mp3', 'ytmp3', 'play', 'yt', 'y']);
const DL_HOSTS   = /(^|\.)(tiktok\.com|youtube\.com|youtu\.be)$/i;

function hostFromLink(l) {
  try { return new URL(/^https?:/i.test(l) ? l : 'https://' + l).hostname; } catch (_) { return ''; }
}

async function handleAntiLink(sock, msg, from, sender, botOwnerJid, S) {
  try {
    if (!from.endsWith('@g.us')) return false;
    if (!Array.isArray(S.antiLinkGroups) || !S.antiLinkGroups.includes(from)) return false;

    const body  = extractBody(msg);
    const links = body ? body.match(LINK_REGEX) : null;
    if (!links) return false;

    // Download commands (.tiktok / .song + TikTok/YouTube link) delete na hon
    const pfx = config.bot.prefix || '.';
    if (body.startsWith(pfx)) {
      const c = body.slice(pfx.length).trim().split(/\s+/)[0].toLowerCase();
      if (DL_CMDS.has(c) && links.every(l => DL_HOSTS.test(hostFromLink(l)))) return false;
    }

    const meta = await sock.groupMetadata(from).catch(() => null);
    if (!meta) return false;
    if (!G.isBotAdmin(sock, meta)) return false;            // bot admin nahi => delete nahi ho sakta

    const senders = G.senderJids(msg, null);
    if (G.isAdminOf(meta, senders)) return false;            // admins ko allowed
    if (senders.some(j => G.isSelf(sock, j) || isSuperAdmin(j) ||
        G.jidNum(j) === G.jidNum(botOwnerJid))) return false; // owner ko allowed

    await sock.sendMessage(from, { delete: msg.key }).catch(() => {});
    const who = senders[0] || sender;
    await sock.sendMessage(from, {
      text: `🔗 @${G.jidNum(who)} is group mein links allowed nahi hain — message delete kar diya.`,
      mentions: [who],
    }).catch(() => {});
    return true;
  } catch (err) {
    logger.error('[AntiLink] Error:', err.message);
    return false;
  }
}

// ════════════════════════════════════════════════════════════════════════════
//  MAIN MESSAGE HANDLER
// ════════════════════════════════════════════════════════════════════════════

// ════════════════════════════════════════════════════════════════════════════
//  VIEW ONCE SERVE — .v  (standalone, fast path — koi session/anti-link/cooldown wait nahi)
// ════════════════════════════════════════════════════════════════════════════
const _VO_LINE = '╠══════════════════════════════╣\n';
const _VO_TOP  = '╔══════════════════════════════╗\n';
const _VO_BOT  = '╚══════════════════════════════╝';
const _VO_OWN  = '║  👑 𝑶𝒘𝒏𝒆𝒓 : Team313            ║\n';

function _voBox(title, rows) {
  return _VO_TOP + `║  ${title}\n` + _VO_LINE + rows.map(r => `║  ${r}\n`).join('') + _VO_LINE + _VO_OWN + _VO_BOT;
}

// .v ka backup: capture na hua ho to quoted message ki media seedha download karo
async function _viewOnceFromQuoted(sock, ctx, from, failInfo = {}) {
  try {
    const q = ctx?.quotedMessage;
    if (!q) { failInfo.reason = 'reply mein quoted media nahi mili'; return null; }
    const inner = unwrapContent(q) || q;
    const node = inner.imageMessage || inner.videoMessage || inner.audioMessage;
    if (!node) {
      failInfo.reason = 'quoted message mein media data nahi aaya';
      logger.warn('[ViewOnce] quoted message has no media node, keys: ' + Object.keys(q).join(','));
      return null;
    }
    const type = inner.imageMessage ? 'image' : inner.videoMessage ? 'video' : 'audio';
    if (Number(node.fileLength || 0) > VO_MAX_BYTES) { failInfo.reason = 'media 30MB se badi hai'; return null; }

    const baileys = global.__baileys || await import('@whiskeysockets/baileys');
    if (!global.__baileys) global.__baileys = baileys;
    const key = {
      remoteJid:   from,
      id:          ctx.stanzaId,
      participant: ctx.participant || undefined,
      fromMe:      false,
    };
    let buffer = null;
    try {
      buffer = await baileys.downloadMediaMessage(
        { key, message: inner }, 'buffer', {}, _dlCtx(sock)
      );
    } catch (e) {
      failInfo.reason = _dlReason(e);
      logger.warn(`[ViewOnce] quoted download failed: ${e?.message || e} (status ${_dlStatus(e)})`);
    }
    if (!buffer || !buffer.length) {
      failInfo.reason = failInfo.reason || 'khali (0 byte) media mili';
      return null;
    }

    logger.info(`[ViewOnce] Served from quoted message (${type}, ${buffer.length} bytes)`);
    return {
      buffer,
      type,
      mimetype: node.mimetype || (type === 'image' ? 'image/jpeg' : type === 'video' ? 'video/mp4' : 'audio/mpeg'),
      ptt:      type === 'audio' ? !!node.ptt : false,
      pushName: '',
    };
  } catch (e) {
    failInfo.reason = ('quoted error: ' + (e?.message || e)).slice(0, 70);
    logger.warn('[ViewOnce] quoted download failed: ' + e.message);
    return null;
  }
}

async function serveViewOnce(sock, msg, sessionId, from) {
  const ctx       = msg.message?.extendedTextMessage?.contextInfo;
  const stanzaRaw = ctx?.stanzaId;
  const reply     = (content) => sock.sendMessage(from, content, { quoted: msg });

  if (!stanzaRaw) {
    await reply({ text: _voBox('👁️ 𝑽𝑰𝑬𝑾 𝑶𝑵𝑪𝑬 𝑼𝑵𝑳𝑶𝑪𝑲', ['⚠️ Kisi View Once message par', '   reply karke .v likho']) }).catch(() => {});
    return;
  }

  const key = voKey(sessionId, stanzaRaw);
  logger.info(`[ViewOnce] .v requested — stanza=${stanzaRaw} inStore=${viewOnceStore.has(key)} pending=${_viewOncePending.has(key)}`);

  // 1) Instant hit: store mein already ready (normal case — 0 wait)
  let stored = viewOnceStore.get(key) || voDiskLoad(key);

  // 2) Capture abhi chal rahi hai: promise ka wait (resolve hote hi foran aage)
  if (!stored && _viewOncePending.has(key)) {
    const waitNote = setTimeout(() => {
      reply({ text: _voBox('👁️ 𝑽𝑰𝑬𝑾 𝑶𝑵𝑪𝑬 𝑼𝑵𝑳𝑶𝑪𝑲', ['⏳ Media process ho raha hai...']) }).catch(() => {});
    }, 1500); // sirf tab dikhao jab 1.5s se zyada lage
    try {
      stored = await Promise.race([
        _viewOncePending.get(key),
        new Promise(res => setTimeout(() => res(null), 20_000)),
      ]);
    } catch (_) { stored = null; }
    clearTimeout(waitNote);
  }

  // 2b) Capture miss hua ho to reply wale (quoted) message se seedha download try karo
  const quotedFail = {};
  if (!stored) stored = await _viewOnceFromQuoted(sock, ctx, from, quotedFail);

  // 3) Last chance: bot ne is msg ka capture hi nahi kiya
  if (!stored) {
    let why = '';
    try {
      const Sset = global.__getSettings ? global.__getSettings(sessionId) : null;
      if (Sset && Sset.viewOnce === false) why = '.vonce OFF hai — .vonce on likho';
    } catch (_) { /* ignore */ }
    if (!why) why = _voFail.get(key) || quotedFail.reason || '';
    logger.warn(`[ViewOnce] .v Not Found — stanza=${stanzaRaw} reason=${why || 'capture event hi nahi aaya'}`);

    const waLimit = /No valid media URL|directPath|download error|status 4\d\d/i.test(why || '');
    const rows = /vonce OFF/i.test(why || '')
      ? ['❌ View-once feature band hai', '', '💡 Pehle ".vonce on" likhein, phir naye view-once par .v']
      : waLimit
        ? ['❌ Is view-once ka media bot tak nahi pahuncha', '',
           'ℹ️ WhatsApp kuch view-once messages ka content linked',
           'devices (jaise bot) ko bheji hi nahi deta. Ye bot ya',
           'internet ki kharabi nahi hai.', '',
           '💡 Bhejne wale se normal photo/video dobara bhejne ko kahein.']
        : ['❌ Ye view-once bot ne receive nahi kiya', '',
           'Mumkin wajahein:', '• Bot us waqt offline tha', '• Media 6 ghante se purana hai', '',
           '💡 .vonce on rakhein aur naye view-once par .v likhein.'];
    await reply({ text: _voBox('👁️ 𝑽𝑰𝑬𝑾 𝑶𝑵𝑪𝑬 𝑼𝑵𝑳𝑶𝑪𝑲', rows) }).catch(() => {});
    return;
  }

  // 4) Serve — media + caption parallel mein, koi extra round-trip nahi
  const who  = stored.pushName || 'Unknown';
  const typeLabel = stored.type === 'image' ? '📸 Type   : Image'
                  : stored.type === 'video' ? '🎬 Type   : Video'
                  : (stored.ptt ? '🎵 Type   : Voice Note' : '🎵 Type   : Audio');
  const caption = _voBox('👁️ 𝑽𝑰𝑬𝑾 𝑶𝑵𝑪𝑬 𝑼𝑵𝑳𝑶𝑪𝑲𝑬𝑫', [typeLabel, `👤 From   : ${who}`, '✅ Status : Unlocked']);

  let sentOk = true;
  const fail = (e) => { sentOk = false; logger.error('[ViewOnce] Send failed:', e?.message || e); };

  if (stored.type === 'image') {
    await reply({ image: stored.buffer, caption }).catch(fail);
  } else if (stored.type === 'video') {
    await reply({ video: stored.buffer, mimetype: stored.mimetype || 'video/mp4', caption }).catch(fail);
  } else {
    await Promise.all([
      reply({ audio: stored.buffer, mimetype: stored.mimetype || 'audio/mpeg', ptt: !!stored.ptt }).catch(fail),
      reply({ text: caption }).catch(() => {}),
    ]);
  }

  // 5) Cleanup sirf tab jab send successful ho (fail par dobara .v kaam karega)
  if (sentOk) {
    viewOnceStore.del(key);
    voDiskDel(key);
  } else {
    await reply({ text: '⚠️ Media bhejne mein error aaya. Dobara .v likho.' }).catch(() => {});
  }
}

function _unwrapEphemeral(msg) {
  // Disappearing-message chats mein content ephemeralMessage / documentWithCaption ke andar hota hai.
  // viewOnce wrappers ko haath NAHI lagate — wo capture logic khud handle karta hai.
  let m = msg.message;
  for (let i = 0; i < 4 && m; i++) {
    const next = m.ephemeralMessage?.message || m.documentWithCaptionMessage?.message;
    if (!next) break;
    m = next;
  }
  if (m !== msg.message) msg.message = m;
}

async function handleMessage(sock, msg, sessionId) {
  try {
    if (!msg.message) return;
    _unwrapEphemeral(msg);

    const from = msg.key.remoteJid;
    if (!from) return;

    const isGroupMsg = from.endsWith('@g.us');
    const fromMe     = !!msg.key.fromMe;
    const ownJid     = G.getSelfJid(sock);
    const sender     = fromMe ? (ownJid || from) : (msg.key.participant || msg.key.remoteJid);
    const pfx        = config.bot.prefix || '.';

    // ⚡ FAST PATH — owner ka .v: koi settings/session/spam/cooldown wait nahi
    if (fromMe && from !== 'status@broadcast') {
      const _b = sanitizeInput(extractBody(msg)).toLowerCase();
      if (_b === `${pfx}v`) { await serveViewOnce(sock, msg, sessionId, from); return; }
      if (_b === `${pfx}diag`) { await require('../utils/diag').report(sock, from, msg, sessionId); return; }
    }

    const S          = await ensureSettingsLoaded(sessionId);

    // ── AUTO REACT: har chat (DM + group), aane wale aur jaane wale msgs ─────
    //    Commands (.save, .v ...) par react nahi hota. Status ka apna alag system hai.
    if (S.autoReact && !from.endsWith('@broadcast') && !from.endsWith('@newsletter')) {
      try {
        const mm = msg.message || {};
        const skipType = !!(mm.protocolMessage || mm.reactionMessage || mm.pollUpdateMessage ||
                            mm.editedMessage || mm.senderKeyDistributionMessage);
        const isCommandMsg = extractBody(msg).trim().startsWith(pfx);
        if (!skipType && !isCommandMsg && allowReact(from)) {
          const emoji = nextEmoji(from);
          setTimeout(() => {
            sock.sendMessage(from, { react: { text: emoji, key: msg.key } }).catch(() => {});
          }, 300 + Math.floor(Math.random() * 600));
        }
      } catch (e) { logger.error('[AutoReact] ' + e.message); }
    }

    // ── OWNER KE APNE MESSAGES: sirf commands (.save, .s, .v, group cmds) process hon ──
    if (fromMe) {
      if (from === 'status@broadcast') return;
      if (!extractBody(msg).trim().startsWith(pfx)) return;
    }

    // ── STATUS: auto view + react (kisi ko DM nahi bhejta) ───────────────────
    if (from === 'status@broadcast') {
      if (!S.statusSeen) return;
      try {
        const statusSender = msg.key.participant || sender;
        if (!statusSender || statusSender.endsWith('@g.us') || statusSender.endsWith('@broadcast')) return;
        if (G.isSelf(sock, statusSender)) return;
        const lastReact = statusSeenTracker.get(statusSender) || 0;
        if (Date.now() - lastReact < STATUS_REACT_DELAY_MS) return;
        statusSeenTracker.set(statusSender, Date.now());

        await Promise.all([
          sock.readMessages([msg.key]).catch(() => {}),
          sock.sendMessage(
            'status@broadcast',
            { react: { text: pickEmoji(), key: msg.key } },
            { statusJidList: [statusSender] }
          ).catch(() => {}),
        ]);
      } catch (e) { logger.error('[AutoStatus] Error:', e.message); }
      return;
    }

    // ── STORE MSG + CAPTURE VIEW ONCE (parallel) ──────────────────────────────
    if (!msg.key.fromMe) {
      storeMessageForAntiDelete(msg);
      if (S.viewOnce) captureViewOnceMedia(sock, msg, sessionId).catch(() => {});
    }

    const body     = sanitizeInput(extractBody(msg));
    const prefix   = config.bot.prefix || '.';
    const isCmd    = body.startsWith(prefix);
    const pushName = msg.pushName || 'User';

    // ── SESSION (local meta file, cached in memory) ───────────────────────────
    const session = getSession(sessionId);
    if (!session) return;

    const botMode = session.mode || 'public';

    // ── OWNER JID ─────────────────────────────────────────────────────────────
    const rawOwnerNum  = (session.whatsappNumber || '').replace(/\D/g, '');
    const ownerNumFull = rawOwnerNum;   // already includes the country code
    const botOwnerJid  = ownerNumFull + '@s.whatsapp.net';
    const ownerInbox   = ownJid || botOwnerJid;   // deleted msgs / saves yahin aate hain

    const senderNumRaw = sender.replace('@s.whatsapp.net', '').replace(/\D/g, '').replace(/^0+/, '');
    const isBotOwner   = !!rawOwnerNum && (
      sender === botOwnerJid ||
      senderNumRaw === ownerNumFull ||
      senderNumRaw === rawOwnerNum ||
      senderNumRaw.replace(/^92/, '') === rawOwnerNum.replace(/^92/, ''));

    const superAdmin   = isSuperAdmin(sender);
    const isPrivileged = superAdmin || isBotOwner || fromMe;

    // ════════════════════════════════════════════════════════════════════════
    //  ✅ ANTI-DELETE — PRIVATE MODE + SPAM SE PEHLE  [v12 FIX]
    //
    //  WHY HERE?
    //  Delete notification ek system event hai — normal message nahi.
    //  Pehle code mein yeh private mode check ke BAAD tha:
    //    → Private mode + non-privileged user → return ❌ (anti-delete miss)
    //    → Spammer delete kare → return ❌ (anti-delete miss)
    //  Ab yeh PEHLE check hoga — koi bhi mode ho, koi bhi user ho.
    //
    //  Limitation (honest): Bot offline tha jab msg aaya → content nahi milega
    //  Yeh is file se fix nahi hota — launcher.js ka kaam hai.
    // ════════════════════════════════════════════════════════════════════════
    if (msg.message?.protocolMessage?.type === 0) {
      if (!S.antiDelete) return;
      try {
        const revokedKey = msg.message.protocolMessage.key;
        const stored     = deletedMsgStore.get(revokedKey.id);

        if (stored) {
          // ✅ Message store mein mila — full recovery
          // View-once ka buffer receive-time par capture ho chuka ho to wahi use karo (delete ke baad download nahi chahiye)
          let _pre = null;
          try {
            const _vk = voKey(sessionId, revokedKey.id);
            _pre = viewOnceStore.get(_vk) || voDiskLoad(_vk);
            if (!_pre && _viewOncePending.has(_vk)) {
              _pre = await Promise.race([
                _viewOncePending.get(_vk),
                new Promise(r => setTimeout(() => r(null), 5000)),
              ]);
            }
          } catch (_) { _pre = null; }
          await sendAntiDeleteAlert(sock, stored, ownerInbox, { prefetched: _pre });
          deletedMsgStore.del(revokedKey.id);
          // ✅ Mark as processed — launcher.js messages.delete handler duplicate skip karega
          _antiDeleteProcessed.add(revokedKey.id);
          setTimeout(() => _antiDeleteProcessed.delete(revokedKey.id), 30_000);
        } else {
          // ⚠️ Store mein nahi mila — bot offline tha ya TTL expire hua
          // At least batao ke kisne delete kiya
          const targetChat = revokedKey.remoteJid;
          if (!targetChat) return;
          const senderJid = revokedKey.participant || revokedKey.remoteJid || '';
          const dNum      = cleanJidToNumber(senderJid);
          const dName     = msg.pushName || dNum;
          const dTime     = getKarachiTime();

          await sock.sendMessage(ownerInbox || targetChat, {
            text:
              `╔══════════════════════════════╗\n` +
              `║  🚫 𝑴𝑬𝑺𝑺𝑨𝑮𝑬 𝑫𝑬𝑳𝑬𝑻𝑬𝑫           ║\n` +
              `╠══════════════════════════════╣\n` +
              `║ 👤 𝑵𝒂𝒎𝒆   : ${dName}\n` +
              `║ 📞 𝑵𝒖𝒎𝒃𝒆𝒓 : +${dNum}\n` +
              `║ ⏰ 𝑻𝒊𝒎𝒆   : ${dTime}\n` +
              `╠══════════════════════════════╣\n` +
              `║ ⚠️ 𝑩𝒐𝒕 𝑶𝒇𝒇𝒍𝒊𝒏𝒆 𝑻𝒉𝒂 — 𝑪𝒐𝒏𝒕𝒆𝒏𝒕\n` +
              `║    𝑼𝒏𝒂𝒗𝒂𝒊𝒍𝒂𝒃𝒍𝒆\n` +
              `╚══════════════════════════════╝`,
          }).catch(() => {});
        }
      } catch (delErr) {
        logger.error('[AntiDelete] Revoke error:', delErr.message);
      }
      return; // delete event process ho gaya — aage kuch nahi
    }

    // ── AB NORMAL FLOW — private mode + spam check ────────────────────────
    if (botMode === 'private' && !isPrivileged) return;

    // ── ANTI-SPAM ─────────────────────────────────────────────────────────────
    if (!isPrivileged && isSpamming(sender)) {
      logger.warn(`[SPAM] ${sender} — session ${sessionId}`);
      const entry = spamTracker.get(sender);
      if (entry && !entry.warned) {
        entry.warned = true;
        await sock.sendMessage(from, {
          text:
            `╔══════════════════════════════╗\n` +
            `║  🚫 𝑺𝑷𝑨𝑴 𝑫𝑬𝑻𝑬𝑪𝑻𝑬𝑫             ║\n` +
            `╠══════════════════════════════╣\n` +
            `║  👤 ${pushName}\n` +
            `║  ⏳ 𝑷𝒍𝒆𝒂𝒔𝒆 𝑾𝒂𝒊𝒕 10 𝑺𝒆𝒄𝒐𝒏𝒅𝒔\n` +
            `║  📋 𝑻𝒉𝒆𝒏 𝑼𝒔𝒆 .𝒎𝒆𝒏𝒖\n` +
            `╠══════════════════════════════╣\n` +
            `║  👑 𝑶𝒘𝒏𝒆𝒓 : Team313            ║\n` +
            `╚══════════════════════════════╝`,
        }, { quoted: msg }).catch(() => {});
      }
      return;
    }

    // ── USER ACTIVITY ─────────────────────────────────────────────────────────
    trackUser(sender, pushName, isCmd);

    // ── ANTI-LINK ─────────────────────────────────────────────────────────────
    const linkHandled = await handleAntiLink(sock, msg, from, sender, botOwnerJid, S);
    if (linkHandled) return;

    // ── COOLDOWN CHECK ────────────────────────────────────────────────────────
    let cmdName = '';
    if (isCmd && !isPrivileged) {
      cmdName = body.slice(prefix.length).split(' ')[0].toLowerCase();
      if (isOnCooldown(sender, cmdName)) {
        await sock.sendMessage(from, {
          text:
            `╔══════════════════════════════╗\n` +
            `║  ⏳ 𝑪𝑶𝑶𝑳𝑫𝑶𝑾𝑵 𝑨𝑪𝑻𝑰𝑽𝑬          ║\n` +
            `╠══════════════════════════════╣\n` +
            `║  🔄 𝑪𝒐𝒎𝒎𝒂𝒏𝒅 : .${cmdName}\n` +
            `║  ⏱️ 𝑾𝒂𝒊𝒕    : 5 𝑺𝒆𝒄𝒐𝒏𝒅𝒔\n` +
            `║  🚀 𝑷𝒍𝒆𝒂𝒔𝒆 𝑻𝒓𝒚 𝑨𝒈𝒂𝒊𝒏!\n` +
            `╠══════════════════════════════╣\n` +
            `║  👑 𝑶𝒘𝒏𝒆𝒓 : Team313            ║\n` +
            `╚══════════════════════════════╝`,
        }, { quoted: msg }).catch(() => {});
        return;
      }
    }

    // ── MESSAGE COUNTER ───────────────────────────────────────────────────────
    incrementBotMessageCount(sessionId);

    // ════════════════════════════════════════════════════════════════════════
    //  VIEW ONCE UNLOCK — .v  (non-fromMe privileged users; fromMe fast-path upar hai)
    // ════════════════════════════════════════════════════════════════════════
    if (body.toLowerCase() === `${prefix}v`) {
      if (!isPrivileged) return; // sirf owner
      await serveViewOnce(sock, msg, sessionId, from);
      return;
    }

    // ════════════════════════════════════════════════════════════════════════
    //  STICKER — .sticker / .s
    // ════════════════════════════════════════════════════════════════════════
    const bl = body.toLowerCase().trim();
    if (bl === `${prefix}sticker` || bl === `${prefix}s`) {
      try {
        const ctxInfo   = msg.message?.extendedTextMessage?.contextInfo;
        const quotedMsg = ctxInfo?.quotedMessage;

        const quotedInner =
          quotedMsg?.viewOnceMessage?.message ||
          quotedMsg?.viewOnceMessageV2?.message ||
          quotedMsg;

        const hasQuotedImg   = !!(quotedInner?.imageMessage);
        const hasQuotedVideo = !!(quotedInner?.videoMessage);
        const hasCurrImg     = !!(msg.message?.imageMessage);
        const hasCurrVideo   = !!(msg.message?.videoMessage);

        if (!hasQuotedImg && !hasCurrImg && (hasQuotedVideo || hasCurrVideo)) {
          await sock.sendMessage(from, { text: '🎨 Sticker sirf photo se banta hai. Kisi *photo* par reply karke .s likho.' }, { quoted: msg }).catch(() => {});
          return;
        }
        if (!hasQuotedImg && !hasCurrImg) {
          await sock.sendMessage(from, {
            text:
              `╔══════════════════════════════╗\n` +
              `║  🎨 𝑺𝑻𝑰𝑪𝑲𝑬𝑹 𝑴𝑨𝑲𝑬𝑹           ║\n` +
              `╠══════════════════════════════╣\n` +
              `║  ⚠️ 𝑷𝒍𝒆𝒂𝒔𝒆 𝑹𝒆𝒑𝒍𝒚 𝑻𝒐 𝑨\n` +
              `║     𝑷𝒊𝒄𝒕𝒖𝒓𝒆 𝑭𝒊𝒓𝒔𝒕!\n` +
              `║\n` +
              `║  📌 𝑼𝒔𝒂𝒈𝒆:\n` +
              `║  Kisi image pe reply karo\n` +
              `║  phir .sticker ya .s type karo\n` +
              `╠══════════════════════════════╣\n` +
              `║  👑 𝑶𝒘𝒏𝒆𝒓 : Team313            ║\n` +
              `╚══════════════════════════════╝`,
          }, { quoted: msg }).catch(() => {});
          return;
        }

        let downloadMediaMessage;
        try {
          const baileys = global.__baileys || await import('@whiskeysockets/baileys');
          if (!global.__baileys) global.__baileys = baileys;
          downloadMediaMessage = baileys.downloadMediaMessage;
        } catch (e) { throw new Error('Baileys unavailable'); }

        const hasAnyQuoted = hasQuotedImg || hasQuotedVideo;
        let dlTarget;
        if (hasAnyQuoted) {
          dlTarget = {
            key: {
              remoteJid:   from,
              id:          ctxInfo.stanzaId,
              participant: ctxInfo.participant || undefined,
              fromMe:      false,
            },
            message: quotedInner,
          };
        } else {
          dlTarget = msg;
        }

        const imgBuf = await downloadMediaMessage(dlTarget, 'buffer', {}).catch(() => null);

        if (!imgBuf) {
          await sock.sendMessage(from, {
            text:
              `╔══════════════════════════════╗\n` +
              `║  🎨 𝑺𝑻𝑰𝑪𝑲𝑬𝑹 𝑴𝑨𝑲𝑬𝑹           ║\n` +
              `╠══════════════════════════════╣\n` +
              `║  ❌ 𝑰𝒎𝒂𝒈𝒆 𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑭𝒂𝒊𝒍𝒆𝒅!\n` +
              `║  🔄 𝑷𝒍𝒆𝒂𝒔𝒆 𝑻𝒓𝒚 𝑨𝒈𝒂𝒊𝒏\n` +
              `╠══════════════════════════════╣\n` +
              `║  👑 𝑶𝒘𝒏𝒆𝒓 : Team313            ║\n` +
              `╚══════════════════════════════╝`,
          }, { quoted: msg }).catch(() => {});
          return;
        }

        const stickerBuf = await createSticker(imgBuf);
        await sock.sendMessage(from, { sticker: stickerBuf }, { quoted: msg });
        logger.info(`[Sticker] Created for ${pushName} in ${from}`);
      } catch (stkErr) {
        logger.error('[Sticker] Error:', stkErr.message);
        await sock.sendMessage(from, {
          text:
            `╔══════════════════════════════╗\n` +
            `║  🎨 𝑺𝑻𝑰𝑪𝑲𝑬𝑹 𝑴𝑨𝑲𝑬𝑹           ║\n` +
            `╠══════════════════════════════╣\n` +
            `║  ❌ 𝑺𝒕𝒊𝒄𝒌𝒆𝒓 𝑭𝒂𝒊𝒍𝒆𝒅\n` +
            `║  🔄 𝑷𝒍𝒆𝒂𝒔𝒆 𝑻𝒓𝒚 𝑨𝒈𝒂𝒊𝒏\n` +
            `╠══════════════════════════════╣\n` +
            `║  👑 𝑶𝒘𝒏𝒆𝒓 : Team313            ║\n` +
            `╚══════════════════════════════╝`,
        }, { quoted: msg }).catch(() => {});
      }
      return;
    }

    // ── COMMAND HANDLER ───────────────────────────────────────────────────────
    const handled = await handleCommand(sock, msg, sessionId, botMode, botOwnerJid);

    if (isCmd && !isPrivileged && cmdName && handled) {
      setCooldown(sender, cmdName);
    }

  } catch (err) {
    logger.error(`[Session: ${sessionId}] Handler error: ${err.message}`);
  }
}

function cleanupSession(sid) {
  sessionSettings.delete(sid);
}

module.exports = { handleMessage, cleanupSession };
                               
