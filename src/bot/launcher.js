'use strict';
// ============================================================
//  launcher.js — Baileys session launcher
//
//  • Auth state is stored on disk (DATA_DIR/sessions/<number>/) with
//    useMultiFileAuthState — mount a Railway Volume at DATA_DIR so it
//    survives redeploys.
//  • Pairing: startBot(number, { phoneNumber, onPairCode }) asks WhatsApp
//    for an 8-character pairing code for that number.
//  • No Firebase, no accounts, no subscription checks.
// ============================================================

const fs = require('fs');

const config  = require('../config/config');
const { logger, registerBot, removeBot } = require('../utils/helpers');
const { handleMessage }                  = require('../handlers/messageHandler');
const store                              = require('../utils/store');
const { getSession, updateSession, deleteSession, sessionDir, listRegisteredSessions } = store;

// ─── SAFE GLOBAL ERROR HANDLERS ──────────────────────────────────────────────
process.on('uncaughtException',  (err) => console.error('UNCAUGHT EXCEPTION:',  err));
process.on('unhandledRejection', (err) => console.error('UNHANDLED REJECTION:', err));

// ─── SILENT LOGGER ────────────────────────────────────────────────────────────
const silentLogger = {
  level: 'silent',
  trace: () => {}, debug: () => {}, info: () => {},
  warn:  () => {}, error: () => {}, fatal: () => {},
  child: () => silentLogger,
};

// ─── BAILEYS LOGGER (warn/error go to Railway logs; BAILEYS_LOG_LEVEL=info for more) ──
const fmtArgs = (a) => a.map((x) => {
  if (x instanceof Error) return x.message;
  if (x && typeof x === 'object') { try { return JSON.stringify(x).slice(0, 300); } catch (_) { return '[obj]'; } }
  return String(x);
}).join(' ');
const WA_LEVEL = (process.env.BAILEYS_LOG_LEVEL || 'warn').toLowerCase();
const waLogger = {
  level: WA_LEVEL,
  trace: () => {}, debug: () => {},
  info:  (...a) => { if (WA_LEVEL === 'info' || WA_LEVEL === 'debug') logger.info('[wa] ' + fmtArgs(a)); },
  warn:  (...a) => logger.warn('[wa] ' + fmtArgs(a)),
  error: (...a) => logger.error('[wa] ' + fmtArgs(a)),
  fatal: (...a) => logger.error('[wa] ' + fmtArgs(a)),
  child: () => waLogger,
};

// ─── RECONNECT CONTROL ────────────────────────────────────────────────────────
const reconnectAttempts = new Map();
const reconnectTimers   = new Map();
const MAX_RECONNECT_ATTEMPTS = 10;

// ─── ACTIVE SOCKETS + STATUS REGISTRY ────────────────────────────────────────
const activeSockets = new Map();
const stopped       = new Set();   // sessions stopped on purpose — do not auto-reconnect
// sessionId -> { status: 'starting'|'pairing'|'connected'|'closed'|'failed', number?, error? }
const runtime = new Map();
const setRuntime = (id, patch) => runtime.set(id, { ...(runtime.get(id) || {}), ...patch });

function getRuntimeStatus(sessionId) {
  return runtime.get(sessionId) || { status: 'none' };
}

// ─── BAILEYS ESM LOADER (cached after first load) ────────────────────────────
let _baileys = null;
async function getBaileys() {
  if (_baileys) return _baileys;
  _baileys = await import('@whiskeysockets/baileys');
  global.__baileys = _baileys;
  return _baileys;
}

function closeSocket(sock) {
  try {
    if (typeof sock.ws?.close === 'function') sock.ws.close();
    else if (typeof sock.end === 'function') sock.end(undefined);
  } catch (_) {}
}

// ─── MAIN BOT FUNCTION ────────────────────────────────────────────────────────
/**
 * @param {string} sessionId  digits only — the WhatsApp number (country code, no +)
 * @param {object} opts
 *   phoneNumber   – number to pair (only needed the first time)
 *   onPairCode    – (code|null, errorMessage?) called once when the pairing code is ready
 *   onConnected   – (sessionId, number)
 *   onDisconnected– (sessionId)
 */
async function startBot(sessionId, opts = {}) {
  const { phoneNumber = null, onPairCode = null, onConnected = null, onDisconnected = null } = opts;

  try {
    const {
      default: makeWASocket,
      DisconnectReason,
      useMultiFileAuthState,
      fetchLatestBaileysVersion,
      makeCacheableSignalKeyStore,
      Browsers,
    } = await getBaileys();

    stopped.delete(sessionId);

    if (activeSockets.has(sessionId)) {
      closeSocket(activeSockets.get(sessionId));
      activeSockets.delete(sessionId);
      await new Promise((r) => setTimeout(r, 1500));
    }

    if (reconnectTimers.has(sessionId)) {
      clearTimeout(reconnectTimers.get(sessionId));
      reconnectTimers.delete(sessionId);
    }

    // Fresh pairing request → start from a clean folder (drops any half-finished attempt).
    if (phoneNumber && !getSession(sessionId)?.linked) deleteSession(sessionId);

    const authDir = sessionDir(sessionId);
    fs.mkdirSync(authDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    let version;
    try {
      ({ version } = await fetchLatestBaileysVersion());
    } catch (_) {
      version = [2, 3000, 1015526];
      logger.warn(`fetchLatestBaileysVersion failed — using fallback: ${version}`);
    }

    try {
      const pkg = JSON.parse(fs.readFileSync(require('path').join(process.cwd(), 'node_modules/@whiskeysockets/baileys/package.json'), 'utf8'));
      logger.info(`[diag] Baileys ${pkg.version} | WA Web version ${JSON.stringify(version)}`);
    } catch (_) { logger.info(`[diag] WA Web version ${JSON.stringify(version)}`); }

    // "Linked" = pairing already finished at some point (creds flag or our own meta flag).
    let linked = !!state.creds.registered || !!getSession(sessionId)?.linked;
    setRuntime(sessionId, { status: linked ? 'starting' : 'pairing' });

    let pairCodeRequested = false;

    const sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys:  makeCacheableSignalKeyStore(state.keys, silentLogger),
      },
      printQRInTerminal:              false,
      logger:                         waLogger,
      browser:                        Browsers.ubuntu('Chrome'),
      connectTimeoutMs:               30_000,
      defaultQueryTimeoutMs:          30_000,
      keepAliveIntervalMs:            25_000,
      markOnlineOnConnect:            true,
      generateHighQualityLinkPreview: false,
      syncFullHistory:                false,
      fireInitQueries:                false,
    });

    activeSockets.set(sessionId, sock);
    sock.ev.on('creds.update', saveCreds);

    // ── Connection handler ─────────────────────────────────────────────────────
    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr, isNewLogin } = update;

      logger.info(`[diag] connection.update: connection=${connection || '-'} qr=${qr ? 'yes' : 'no'} isNewLogin=${!!isNewLogin} err=${lastDisconnect?.error?.message || '-'} status=${lastDisconnect?.error?.output?.statusCode || '-'}`);

      // Pairing code accepted on the phone — remember it right away, so the
      // automatic restart that WhatsApp forces next doesn't look like a failed pairing.
      if (isNewLogin && !linked) {
        linked = true;
        updateSession(sessionId, { linked: true });
        setRuntime(sessionId, { status: 'starting' });
      }

      // A `qr` event means the socket is ready to register — ask for a pairing code instead.
      if (qr && phoneNumber && !linked && !pairCodeRequested) {
        pairCodeRequested = true;
        try {
          const code = await sock.requestPairingCode(phoneNumber);
          logger.info(`Pairing code ready for +${phoneNumber}`);
          if (onPairCode) onPairCode(code);
        } catch (err) {
          logger.error(`Pair code error: ${err.message}`);
          setRuntime(sessionId, { status: 'failed', error: err.message });
          if (onPairCode) onPairCode(null, err.message);
        }
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        // Event from an old socket that was already replaced — ignore it.
        if (activeSockets.get(sessionId) !== sock) return;

        logger.warn(`Bot ${sessionId} disconnected. Code: ${statusCode}`);
        activeSockets.delete(sessionId);
        removeBot(sessionId);

        if (stopped.has(sessionId)) return;

        // Pairing was never completed (code expired / not entered) → clean up, don't retry.
        if (!linked && !state.creds.registered) {
          reconnectAttempts.delete(sessionId);
          deleteSession(sessionId);
          setRuntime(sessionId, { status: 'failed', error: 'Pairing was not completed. Please try again.' });
          if (onDisconnected) onDisconnected(sessionId);
          return;
        }

        if (statusCode === DisconnectReason.loggedOut) {
          // User removed the linked device in WhatsApp → forget this session.
          reconnectAttempts.delete(sessionId);
          deleteSession(sessionId);
          setRuntime(sessionId, { status: 'closed' });
          if (onDisconnected) onDisconnected(sessionId);
          return;
        }

        try { updateSession(sessionId, { status: 'inactive' }); } catch (_) {}
        setRuntime(sessionId, { status: 'starting' });

        const attempts = (reconnectAttempts.get(sessionId) || 0) + 1;
        reconnectAttempts.set(sessionId, attempts);

        if (attempts > MAX_RECONNECT_ATTEMPTS) {
          logger.error(`Max reconnect attempts reached for ${sessionId}`);
          reconnectAttempts.delete(sessionId);
          setRuntime(sessionId, { status: 'closed' });
          if (onDisconnected) onDisconnected(sessionId);
          return;
        }

        // 515 = "restart required" — happens right after a successful pairing; retry fast.
        const delay = statusCode === DisconnectReason.restartRequired
          ? 500
          : Math.min(5000 * attempts, 60_000);
        logger.info(`Reconnecting ${sessionId} in ${delay}ms (attempt ${attempts})`);

        const timer = setTimeout(() => {
          reconnectTimers.delete(sessionId);
          startBot(sessionId, { onConnected, onDisconnected }).catch((e) => logger.error(e.message));
        }, delay);
        reconnectTimers.set(sessionId, timer);
      }

      if (connection === 'open') {
        reconnectAttempts.delete(sessionId);

        const rawId     = sock.user?.id || '';
        const botNumber = rawId.split('@')[0].split(':')[0];

        logger.info(`Bot ${sessionId} connected as +${botNumber}`);
        registerBot(sessionId, sock, 'public');
        setRuntime(sessionId, { status: 'connected', number: botNumber, error: null });

        const meta = getSession(sessionId);
        updateSession(sessionId, { status: 'active', whatsappNumber: botNumber });

        // Welcome message only once, right after pairing (not on every redeploy).
        if (!meta?.welcomed) {
          updateSession(sessionId, { welcomed: true });
          // Bot-connected message (owner ka diya hua exact text)
          const welcomeMsg = [
            '╔═══〔 ✦ 𝐓𝐄𝐀𝐌 𝟑𝟏𝟑 𝐁𝐎𝐓 ✦ 〕═══╗',
            '',
            '✅ 𝐁𝐎𝐓 𝐂𝐎𝐍𝐍𝐄𝐂𝐓𝐄𝐃 𝐒𝐔𝐂𝐂𝐄𝐒𝐒𝐅𝐔𝐋𝐋𝐘!',
            '',
            '╭━━━━━━━━━━━━━━━━━━╮',
            '┃ 🤖 𝐘𝐎𝐔𝐑 𝐁𝐎𝐓 𝐈𝐒 𝐍𝐎𝐖 𝐀𝐂𝐓𝐈𝐕𝐄!',
            '┃',
            '┃ 📋 Type .menu',
            '┃ ┗ Explore All Available Commands',
            '┃',
            '┃ 👑 Type .owner',
            '┃ ┗ Get Owner Contact Information',
            '╰━━━━━━━━━━━━━━━━━━╯',
            '',
            '╭━━━〔 👑 𝐎𝐖𝐍𝐄𝐑 𝐈𝐍𝐅𝐎 〕━━━╮',
            '┃',
            '┃ 𝐓𝐄𝐀𝐌 𝟑𝟏𝟑',
            '┃ Dedicated Bot Developer',
            '┃ Professional IT & Tech Expert',
            '┃',
            '┃ 📞 𝐂𝐎𝐍𝐓𝐀𝐂𝐓 𝐍𝐔𝐌𝐁𝐄𝐑𝐒',
            '┃ +923494807155',
            '┃ +923484304981',
            '╰━━━━━━━━━━━━━━━━━━━━╯',
            '',
            '💻 𝐃𝐄𝐕𝐄𝐋𝐎𝐏𝐄𝐑 & 𝐈.𝐓. 𝐄𝐗𝐏𝐄𝐑𝐓',
            '',
            'Need help with WhatsApp bots, technical',
            'support, development or IT-related work?',
            '',
            'Feel free to contact us for professional',
            'assistance and technical solutions.',
            '',
            '╚══════〔 🚀 𝐏𝐎𝐖𝐄𝐑𝐄𝐃 𝐁𝐘 𝐓𝐄𝐀𝐌 𝟑𝟏𝟑 〕══════╝',
          ].join('\n');
          const jid = `${botNumber}@s.whatsapp.net`;
          await sock.sendMessage(jid, { text: welcomeMsg }).catch(() => {});
        }

        if (onConnected) onConnected(sessionId, botNumber);
      }
    });

    // ── Message handler ────────────────────────────────────────────────────────
    // 🩺 diagnosis tap (sirf dekhta hai, kuch badalta nahi)
    sock.ev.on('messages.upsert', ({ messages, type }) => {
      try { require('../utils/diag').inspect(sock, messages, type, sessionId); } catch (_) {}
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      await Promise.allSettled(
        messages
          .filter(msg => msg.message)
          .map(msg => handleMessage(sock, msg, sessionId).catch(err => logger.error(err.message)))
      );
    });

    // ════════════════════════════════════════════════════════════════════════
    // ✅ messages.delete EVENT — v12 FIXED
    //
    // Jab koi message delete karta hai, Baileys 2 events fire kar sakta hai:
    //   1. messages.upsert → protocolMessage (type=0) → messageHandler handle karta hai
    //   2. messages.delete → YEH EVENT → safety net hai
    //
    // ❌ PEHLE KA BUG (launcher_FINAL):
    //    Comment mein "duplicate check ke saath" likha tha — lekin check tha hi nahi!
    //    Dono events fire hote → same deletion TWICE process hoti:
    //      1st: protocolMessage → recovery alert ✅ → store se delete
    //      2nd: messages.delete → store empty → "Bot offline tha" ❌ (GALAT!)
    //
    // ✅ AB KYA HOTA HAI:
    //    messageHandler protocolMessage process kare → global.__antiDeleteProcessed mein mark kare
    //    messages.delete fire ho (400ms delay ke baad) → already processed? → SKIP ✅
    //    Bot offline tha → store mein tha hi nahi → messages.delete process kare ✅
    // ════════════════════════════════════════════════════════════════════════
    sock.ev.on('messages.delete', async (item) => {
      try {
        const keys = item?.keys || [];
        if (!keys.length) return;

        const getSettings = global.__getSettings;
        if (!getSettings) return;
        const S = getSettings(sessionId);
        if (!S?.antiDelete) return;

        // ✅ FIX: 400ms wait karo — protocolMessage path ko pehle run karne do
        // protocolMessage aata hai messages.upsert se jo is se pehle fire hota hai
        await new Promise(r => setTimeout(r, 400));

        logger.info(`[AntiDelete] messages.delete — ${keys.length} key(s) — session: ${sessionId}`);

        for (const key of keys) {
          try {
            const keyId = key.id;

            // ✅ FIX: Duplicate check — protocolMessage path ne already handle kiya?
            const alreadyProcessed = global.__antiDeleteProcessed?.has(keyId);
            if (alreadyProcessed) {
              logger.info(`[AntiDelete] Key ${keyId} already handled by protocolMessage — skip`);
              global.__antiDeleteProcessed.delete(keyId);
              continue;
            }

            // ✅ Check: store mein hai ya nahi
            // (store mein nahi = bot offline tha ya TTL expire — ab bhi notify karo)
            const fakeMsg = {
              key: {
                remoteJid:   key.remoteJid,
                fromMe:      false,
                id:          `del_${keyId}_${sessionId}`, // ✅ FIX: unique ID (timestamp collision hata)
                participant: key.participant || undefined,
              },
              message: {
                protocolMessage: {
                  type: 0,
                  key:  key,
                },
              },
              pushName:         '',
              messageTimestamp: Math.floor(Date.now() / 1000),
            };

            await handleMessage(sock, fakeMsg, sessionId).catch(err => {
              logger.error(`[AntiDelete] messages.delete handleMessage error: ${err.message}`);
            });

          } catch (keyErr) {
            logger.error(`[AntiDelete] Key processing error: ${keyErr.message}`);
          }
        }
      } catch (err) {
        logger.error('[messages.delete] Handler error:', err.message);
      }
    });

    return sock;

  } catch (err) {
    console.error('BOT START ERROR:', err);
    throw err;
  }
}

// ─── STOP BOT ─────────────────────────────────────────────────────────────────
async function stopBot(sessionId) {
  try {
    if (reconnectTimers.has(sessionId)) {
      clearTimeout(reconnectTimers.get(sessionId));
      reconnectTimers.delete(sessionId);
    }

    reconnectAttempts.delete(sessionId);
    stopped.add(sessionId);

    if (activeSockets.has(sessionId)) {
      try { activeSockets.get(sessionId).end(undefined); } catch (_) {}
      activeSockets.delete(sessionId);
    }

    removeBot(sessionId);
    try { updateSession(sessionId, { status: 'inactive' }); } catch (_) {}
    logger.info(`Bot ${sessionId} stopped`);
  } catch (e) {
    console.error(e);
  }
}

// ─── RESTORE SAVED SESSIONS ON SERVER START ──────────────────────────────────
async function restoreAllSessions() {
  const ids = listRegisteredSessions();
  logger.info(`Restoring ${ids.length} saved session(s)...`);
  for (const id of ids) {
    startBot(id).catch((e) => logger.error(`Restore failed for ${id}: ${e.message}`));
    await new Promise((r) => setTimeout(r, 2000));   // stagger connections
  }
}

module.exports = { startBot, stopBot, getRuntimeStatus, restoreAllSessions };
