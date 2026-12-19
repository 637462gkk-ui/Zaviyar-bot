'use strict';
// ============================================================
//  groupUtils.js — JID / group-admin helpers
//
//  WhatsApp ab kuch groups mein phone-number JID (xxx@s.whatsapp.net) ki
//  jagah LID (xxx@lid) use karta hai. Is liye admin / bot checks sirf
//  `p.id === sender` par nahi, balki id + lid + phoneNumber teeno ke
//  digits compare karke hote hain.
// ============================================================

/** "923001234567:12@s.whatsapp.net" -> "923001234567" */
function jidNum(jid) {
  if (!jid || typeof jid !== 'string') return '';
  return jid.split('@')[0].split(':')[0].replace(/\D/g, '');
}

/** Bot ke linked account ka apna (owner ka) inbox JID. */
function getSelfJid(sock) {
  const num = jidNum(sock?.user?.id);
  return num ? `${num}@s.whatsapp.net` : null;
}

/** Bot account ke saare numeric identifiers (phone + lid). */
function selfNums(sock) {
  return [sock?.user?.id, sock?.user?.lid].map(jidNum).filter(Boolean);
}

/** Ek participant object ke saare numeric identifiers. */
function participantNums(p) {
  return [p?.id, p?.lid, p?.phoneNumber, p?.jid].map(jidNum).filter(Boolean);
}

/** Message bhejne wale ke saare possible JIDs (PN + LID alt). */
function senderJids(msg, fallbackOwnJid) {
  if (msg?.key?.fromMe && fallbackOwnJid) return [fallbackOwnJid];
  const k = msg?.key || {};
  return [k.participant, k.participantAlt, k.remoteJid && !k.remoteJid.endsWith('@g.us') ? k.remoteJid : null]
    .filter(Boolean);
}

/** Kya diye gaye JIDs mein se koi bhi group ka admin hai? */
function isAdminOf(meta, jids) {
  if (!meta?.participants) return false;
  const adminNums = new Set(
    meta.participants.filter(p => p.admin).flatMap(participantNums)
  );
  return [].concat(jids || []).map(jidNum).some(n => n && adminNums.has(n));
}

/** Kya bot khud group admin hai? */
function isBotAdmin(sock, meta) {
  if (!meta?.participants) return false;
  const mine = new Set(selfNums(sock));
  return meta.participants
    .filter(p => p.admin)
    .some(p => participantNums(p).some(n => mine.has(n)));
}

/** Kya yeh JID bot khud hai? */
function isSelf(sock, jid) {
  return selfNums(sock).includes(jidNum(jid));
}

/** "@923001234567" jaisa mention label. */
function mentionLabel(jid) {
  return `@${jidNum(jid) || String(jid).split('@')[0]}`;
}

module.exports = {
  jidNum, getSelfJid, selfNums, participantNums, senderJids,
  isAdminOf, isBotAdmin, isSelf, mentionLabel,
};
