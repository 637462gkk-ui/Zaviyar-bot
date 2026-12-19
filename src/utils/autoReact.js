'use strict';
// ============================================================
//  autoReact.js — har chat mein har msg par alag emoji
//  - har chat ka apna shuffle-bag: jab tak saare emoji na aa jayen, koi repeat nahi
//  - spam se bachao: ek chat mein kam az kam MIN_GAP_MS ka gap,
//    aur poore bot par 1 minute mein MAX_PER_MIN se zyada reactions nahi
// ============================================================

const EMOJIS = [
  '😂','🥲','💋','🙂','🫂','♥️','🙌🏻','🚩','🤭','🌎','🫠','❤️‍🩹','🚬','🎁','😚','🤥',
  '💀','👽','🫀','💍','👑','🐥','🐣','🦅','🌼','🌸','🌝','🔥','🎈','🧸','🎊','🪄',
  '🎀','🇵🇰','🔮','💯','😘',
];
const POOL = [...new Set(EMOJIS)];

const MIN_GAP_MS  = 1000;   // ek chat mein do reactions ke beech kam az kam itna gap
const MAX_PER_MIN = 30;     // poore bot par 1 minute mein itne se zyada nahi

const state = new Map();    // chatId -> { bag, last, lastAt }
let windowStart = Date.now();
let windowCount = 0;

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function nextEmoji(chatId) {
  let st = state.get(chatId);
  if (!st) { st = { bag: [], last: null, lastAt: 0 }; state.set(chatId, st); }
  if (!st.bag.length) {
    st.bag = shuffle(POOL.slice());
    // naye round ka pehla emoji pichle round ke aakhri jaisa na ho
    const end = st.bag.length - 1;
    if (end > 0 && st.bag[end] === st.last) {
      const i = Math.floor(Math.random() * end);
      [st.bag[i], st.bag[end]] = [st.bag[end], st.bag[i]];
    }
  }
  st.last = st.bag.pop();
  return st.last;
}

function allowReact(chatId) {
  const now = Date.now();
  if (now - windowStart >= 60_000) { windowStart = now; windowCount = 0; }
  if (windowCount >= MAX_PER_MIN) return false;
  let st = state.get(chatId);
  if (st && now - st.lastAt < MIN_GAP_MS) return false;
  if (!st) { st = { bag: [], last: null, lastAt: 0 }; state.set(chatId, st); }
  st.lastAt = now;
  windowCount++;
  return true;
}

// purani chats ka hisaab saaf karo (RAM bachao)
setInterval(() => {
  const cutoff = Date.now() - 3600_000;
  for (const [k, v] of state.entries()) if (v.lastAt < cutoff) state.delete(k);
}, 30 * 60 * 1000).unref();

module.exports = { nextEmoji, allowReact, POOL, MIN_GAP_MS, MAX_PER_MIN };
