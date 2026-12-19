'use strict';
// ============================================================
//  diag.js — sirf DIAGNOSIS (.v aur delete-recovery kyun fail hote hain)
//  - Har aane wale media / view-once / delete / khali message ka STRUCTURE note karta hai
//    (text ya media ka content nahi, sirf "link aaya ya nahi" jaisi haqeeqat)
//  - Agar media bina link ke aaye to WhatsApp se content dobara maangta hai (placeholder resend)
//  - Owner "Message yourself" chat mein  .diag  likhe to rapor milti hai
// ============================================================
const MAX = 25;
const log = (global.__diagLog = global.__diagLog || []);
const asked = new Set();
let _logger = null;
try { _logger = require('pino')({ level: 'info' }); } catch (_) {}
const out = (s) => { try { (_logger ? _logger.info(s) : console.log(s)); } catch (_) {} };

const WRAP = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage'];
const MEDIA = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage', 'ptvMessage'];

const kind = (j) => !j ? '-' : j.endsWith('@g.us') ? 'group' : j.endsWith('@lid') ? 'lid' : j.endsWith('@broadcast') ? 'status' : 'pn';

function describe(msg, evtType) {
  const e = {
    t: new Date().toISOString().slice(11, 19), evt: evtType,
    id: String(msg?.key?.id || '').slice(-8), fromMe: !!msg?.key?.fromMe,
    chat: kind(msg?.key?.remoteJid), stub: msg?.messageStubType ?? null,
  };
  const m = msg?.message;
  if (!m) { e.content = 'NONE'; e.interesting = true; return e; }
  e.top = Object.keys(m).join(',');
  let cur = m; const wraps = [];
  for (let i = 0; i < 5 && cur; i++) {
    const w = WRAP.find((k) => cur[k]?.message);
    if (!w) break;
    wraps.push(w); cur = cur[w].message;
  }
  if (wraps.length) e.wraps = wraps.join('>');
  if (m.protocolMessage) { e.proto = m.protocolMessage.type; e.interesting = true; }
  if (m.protocolMessage && m.protocolMessage.type === 0) {
    try {
      const st = global.__deletedMsgStore && global.__deletedMsgStore.get(m.protocolMessage.key?.id);
      e.stored = st ? (Object.keys(st.message || {}).join(',') || 'EMPTY') : 'NOT-IN-STORE';
    } catch (_) { e.stored = 'ERR'; }
  }
  const mk = MEDIA.find((k) => cur?.[k]);
  if (mk) {
    const n = cur[mk];
    e.media = {
      kind: mk.replace('Message', ''), url: !!n.url, directPath: !!n.directPath,
      mediaKey: !!(n.mediaKey && n.mediaKey.length), viewOnce: !!(n.viewOnce || wraps.some((w) => /viewOnce/.test(w))),
      size: Number(n.fileLength || 0), thumb: !!(n.jpegThumbnail && n.jpegThumbnail.length),
    };
    e.interesting = true;
  } else if (!e.proto) {
    const keys = Object.keys(cur || {}).filter((k) => k !== 'messageContextInfo' && k !== 'senderKeyDistributionMessage');
    const isText = keys.some((k) => /conversation|extendedText|reaction|pollUpdate|pollCreation|editedMessage/.test(k));
    if (!keys.length) { e.content = 'EMPTY(only context)'; e.interesting = true; }
    else if (!isText) { e.other = keys.join(','); e.interesting = true; }
  }
  return e;
}

function inspect(sock, messages, evtType, sessionId) {
  for (const msg of messages || []) {
    try {
      const e = describe(msg, evtType);
      if (!e.interesting) continue;
      delete e.interesting;
      const noLink = e.media && !e.media.url && !e.media.directPath;
      const empty = e.content === 'NONE' || e.content === 'EMPTY(only context)';
      // Experimental: bina link / khali message ho to WhatsApp se content dobara maango
      if (!e.fromMe && (noLink || empty) && msg.key?.id && !asked.has(msg.key.id)
          && typeof sock.requestPlaceholderResend === 'function' && e.chat !== 'status') {
        asked.add(msg.key.id);
        if (asked.size > 500) asked.clear();
        e.resend = 'requested';
        Promise.resolve(sock.requestPlaceholderResend(msg.key)).then(
          () => out(`[DIAG] resend request sent id=${e.id}`),
          (err) => out(`[DIAG] resend request failed id=${e.id}: ${err?.message || err}`)
        );
      } else if (e.media && e.media.directPath && asked.has(msg.key?.id)) {
        e.resend = 'RESEND ANSWERED (link aa gaya)';
      }
      log.push(e); if (log.length > MAX) log.shift();
      out('[DIAG] ' + JSON.stringify(e));
    } catch (_) { /* diagnosis kabhi bot ko na roke */ }
  }
}

function verdict() {
  const media = log.filter((x) => x.media && !x.fromMe);
  if (!media.length) return '⚪ Abhi koi media message record nahi hua. Dosre number se photo / view-once bhejein, phir .diag likhein.';
  const noLink = media.filter((x) => !x.media.url && !x.media.directPath);
  const empty = log.filter((x) => !x.fromMe && (x.content === 'NONE' || x.content === 'EMPTY(only context)'));
  const answered = log.filter((x) => x.resend && x.resend.startsWith('RESEND ANSWERED'));
  const lines = [];
  if (noLink.length) {
    lines.push(`🔴 ${noLink.length}/${media.length} media messages WhatsApp ne BINA download-link ke bheje. Is soorat mein bot code se download mumkin nahi — masla WhatsApp/account side ka hai (code ka nahi).`);
    const vo = noLink.filter((x) => x.media.viewOnce).length;
    if (vo) lines.push(`   Inmein ${vo} view-once hain (WhatsApp linked device ko view-once ka link nahi deta).`);
  } else lines.push(`🟢 Media ka link aa raha hai (${media.length}). Masla download/store wale hisse mein hai — Railway logs mein [ViewOnce] lines dekhni hongi.`);
  if (empty.length) lines.push(`🟠 ${empty.length} messages khali content ke saath aaye (delete recovery mein "Unknown" isi wajah se).`);
  if (answered.length) lines.push(`✅ ${answered.length} baar placeholder-resend se content wapas mila — fix kaam kar raha hai.`);
  else if (log.some((x) => x.resend === 'requested')) lines.push('⏳ Content dobara maanga gaya, abhi jawab nahi aaya (phone online hona chahiye).');
  return lines.join('\n');
}

async function report(sock, from, msg, sessionId) {
  let ver = 'n/a';
  try { ver = require('@whiskeysockets/baileys/package.json').version; } catch (_) {
    try { ver = require('../../package.json').dependencies['@whiskeysockets/baileys']; } catch (__) {}
  }
  let S = {};
  try { S = (global.__getSettings && global.__getSettings(sessionId)) || {}; } catch (_) {}
  const rows = log.slice(-8).map((x) => {
    const med = x.media ? ` ${x.media.kind}${x.media.viewOnce ? '(VO)' : ''} url=${+x.media.url} dp=${+x.media.directPath} key=${+x.media.mediaKey}` : '';
    return `${x.t} ${x.fromMe ? 'me' : 'in'} ${x.chat}${x.proto !== undefined ? ' REVOKE' + x.proto : ''}${x.content ? ' ' + x.content : ''}${x.other ? ' ' + x.other : ''}${med}${x.stored ? ' stored=[' + x.stored + ']' : ''}${x.stub ? ' stub=' + x.stub : ''}${x.resend ? ' [' + x.resend + ']' : ''}`;
  });
  const text =
    `🩺 *DIAG REPORT*\nBaileys: ${ver} | Node: ${process.version}\n` +
    `viewOnce: ${S.viewOnce} | antiDelete: ${S.antiDelete}\n\n` +
    `${verdict()}\n\n*Last events:*\n${rows.join('\n') || '(koi nahi)'}`;
  await sock.sendMessage(from, { text }, { quoted: msg }).catch(() => {});
}

module.exports = { inspect, report };
