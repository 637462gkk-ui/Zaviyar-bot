'use strict';
// ============================================================
//  store.js — local file storage (Firebase replacement)
//
//  Layout (DATA_DIR = Railway Volume mount, e.g. /data):
//    DATA_DIR/sessions/<number>/creds.json ... (Baileys auth files)
//    DATA_DIR/sessions/<number>/meta.json      (mode, settings, owner number)
// ============================================================

const fs   = require('fs');
const path = require('path');

const DATA_DIR     = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');
fs.mkdirSync(SESSIONS_DIR, { recursive: true });

const ID_RE = /^[0-9]{8,15}$/;
const isValidId = (id) => typeof id === 'string' && ID_RE.test(id);

const sessionDir = (id) => {
  if (!isValidId(id)) throw new Error('Invalid session id');
  return path.join(SESSIONS_DIR, id);
};
const metaFile = (id) => path.join(sessionDir(id), 'meta.json');

const cache = new Map();

function getSession(id) {
  if (!isValidId(id)) return null;
  if (cache.has(id)) return cache.get(id);
  try {
    const data = JSON.parse(fs.readFileSync(metaFile(id), 'utf8'));
    cache.set(id, data);
    return data;
  } catch (_) {
    return null;
  }
}

function writeMeta(id, data) {
  fs.mkdirSync(sessionDir(id), { recursive: true });
  const tmp = metaFile(id) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, metaFile(id));
  cache.set(id, data);
}

function updateSession(id, patch) {
  const cur = getSession(id) || { sessionId: id, mode: 'public', createdAt: Date.now() };
  writeMeta(id, { ...cur, ...patch, sessionId: id });
}

function deleteSession(id) {
  cache.delete(id);
  try { fs.rmSync(sessionDir(id), { recursive: true, force: true }); } catch (_) {}
}

/** Session ids whose pairing finished (credentials saved) — safe to auto-start. */
function listRegisteredSessions() {
  let ids = [];
  try { ids = fs.readdirSync(SESSIONS_DIR); } catch (_) {}
  return ids.filter((id) => {
    if (!isValidId(id)) return false;
    if (!fs.existsSync(path.join(SESSIONS_DIR, id, 'creds.json'))) return false;
    const meta = getSession(id);
    return !!(meta && (meta.linked || meta.whatsappNumber));
  });
}

module.exports = {
  DATA_DIR, SESSIONS_DIR,
  isValidId, sessionDir,
  getSession, updateSession, deleteSession, listRegisteredSessions,
};
