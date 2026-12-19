// ============================================================
//  Web server — one Node service on Railway:
//    GET  /              → pairing page (web/public/index.html)
//    POST /api/pair      → { number } → { code }  (WhatsApp pairing code)
//    GET  /api/status/:n → pairing / connection status
//    GET  /health        → Railway healthcheck
//  No login, no database, no payments. Sessions live on disk (DATA_DIR).
// ============================================================

require('dotenv').config();
require('../speed-boost');

const crypto    = require('crypto');
const path      = require('path');
const http      = require('http');
const express   = require('express');
const helmet    = require('helmet');
const rateLimit = require('express-rate-limit');

const config = require('../src/config/config');
const store  = require('../src/utils/store');
const { logger, getAllActiveBots } = require('../src/utils/helpers');
const { startBot, stopBot, getRuntimeStatus, restoreAllSessions } = require('../src/bot/launcher');

// Optional: set ACCESS_KEY in Railway Variables to keep strangers from pairing numbers on your server.
const ACCESS_KEY = process.env.ACCESS_KEY || '';

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** "0349 4807155" -> "923494807155" (leading 0 + 11 digits is treated as a Pakistani number). */
function normalizeNumber(input) {
  let n = String(input || '').replace(/\D/g, '');
  if (/^0[0-9]{10}$/.test(n)) n = '92' + n.slice(1);
  return n;
}

const app    = express();
const server = http.createServer(app);

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/', rateLimit(config.rateLimit.general));
const pairLimiter = rateLimit(config.rateLimit.pairing);

// ─── PAGE INFO ───────────────────────────────────────────────────────────────
app.get('/api/info', (req, res) => {
  res.json({ requiresKey: !!ACCESS_KEY, ownerName: config.owner.name, ownerNumber: config.owner.number });
});

// ─── PAIR ────────────────────────────────────────────────────────────────────
app.post('/api/pair', pairLimiter, async (req, res) => {
  try {
    const { number, key } = req.body || {};

    if (ACCESS_KEY && !safeEqual(key || '', ACCESS_KEY))
      return res.status(403).json({ error: 'Wrong access key.' });

    const id = normalizeNumber(number);
    if (!store.isValidId(id))
      return res.status(400).json({ error: 'Invalid number. Enter it with country code, e.g. 923494807155.' });

    const rt = getRuntimeStatus(id);
    if (rt.status === 'connected')
      return res.json({ success: true, status: 'connected', number: id, message: 'This number is already connected.' });

    if (store.listRegisteredSessions().includes(id))
      return res.json({
        success: true, status: 'already',
        message: 'This number is already linked. Bot is starting. To pair again, first remove the device from WhatsApp > Linked devices.',
      });

    const known = new Set([...store.listRegisteredSessions(), ...getAllActiveBots().map(b => b.sessionId)]);
    if (!known.has(id) && known.size >= config.bot.maxSessions)
      return res.status(429).json({ error: 'Server is full right now. Try again later.' });

    const result = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
      const timer = setTimeout(() => finish({ error: 'Timed out waiting for WhatsApp. Please try again.' }), 45_000);

      startBot(id, {
        phoneNumber: id,
        onPairCode: (code, err) => finish(code ? { code } : { error: err || 'Could not get a pairing code.' }),
        onConnected:    (sid, num) => logger.success(`Paired and connected: +${num}`),
        onDisconnected: (sid)      => logger.warn(`Session ended: ${sid}`),
      }).catch((e) => finish({ error: e.message }));
    });

    if (result.error) {
      await stopBot(id);
      store.deleteSession(id);
      return res.status(502).json({ error: result.error });
    }

    const code = String(result.code).replace(/(.{4})(?=.)/, '$1-');
    return res.json({ success: true, status: 'pairing', number: id, code });

  } catch (err) {
    logger.error('POST /api/pair error:', err.message);
    return res.status(500).json({ error: 'Failed to start pairing.' });
  }
});

// ─── STATUS ──────────────────────────────────────────────────────────────────
app.get('/api/status/:number', (req, res) => {
  const id = normalizeNumber(req.params.number);
  if (!store.isValidId(id)) return res.status(400).json({ error: 'Invalid number.' });
  const rt = getRuntimeStatus(id);
  res.json({ status: rt.status, error: rt.error || null });
});

// ─── HEALTH CHECK ────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: Math.floor(process.uptime()), liveBots: getAllActiveBots().length });
});

// ─── 404 / ERRORS ────────────────────────────────────────────────────────────
app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API route not found.' });
  return res.status(404).sendFile(path.join(__dirname, 'public', 'index.html'));
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  logger.error('Express unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error.' });
});

// ─── START ───────────────────────────────────────────────────────────────────
const PORT = config.port || 3000;
server.listen(PORT, '0.0.0.0', () => {
  logger.success(`Server on port ${PORT} — data dir: ${store.DATA_DIR}`);
  if (!ACCESS_KEY) logger.warn('ACCESS_KEY is not set — anyone with the URL can pair a number.');
  restoreAllSessions().catch((e) => logger.error('Restore error:', e.message));
});

const shutdown = (sig) => {
  logger.warn(`${sig} received — shutting down...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));

module.exports = app;
