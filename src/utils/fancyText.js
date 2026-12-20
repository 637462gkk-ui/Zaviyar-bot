'use strict';
// ============================================================
//  Fancy Unicode text — .fancy command + bot ke jawabon ki bold styling
//  Sab styles Unicode "Mathematical Alphanumeric" (ya similar) code points hain —
//  koi font/image nahi, seedha copy-paste hone wala text.
// ============================================================
const cp = String.fromCodePoint;

// upper/lower/digit = us style ke pehle code point (A, a, 0); ex = alag se rakhe huay harf
function mk({ upper, lower, digit, ex = {} }) {
  return (s) => {
    let out = '';
    for (const ch of String(s)) {
      const c = ch.codePointAt(0);
      if (ex[ch]) out += ex[ch];
      else if (upper !== undefined && c >= 65 && c <= 90) out += cp(upper + c - 65);
      else if (lower !== undefined && c >= 97 && c <= 122) out += cp(lower + c - 97);
      else if (digit !== undefined && c >= 48 && c <= 57) out += cp(digit + c - 48);
      else out += ch;
    }
    return out;
  };
}
const smallCaps = (s) => {
  const M = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀsᴛᴜᴠᴡxʏᴢ';
  return [...String(s)].map((ch) => { const c = ch.toLowerCase().codePointAt(0); return c >= 97 && c <= 122 ? [...M][c - 97] : ch; }).join('');
};
const circled = (s) => [...String(s)].map((ch) => {
  const c = ch.codePointAt(0);
  if (c >= 65 && c <= 90) return cp(0x24B6 + c - 65);
  if (c >= 97 && c <= 122) return cp(0x24D0 + c - 97);
  if (c >= 49 && c <= 57) return cp(0x2460 + c - 49);
  if (c === 48) return cp(0x24EA);
  return ch;
}).join('');

const SCRIPT_EX = { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' };
const FRAKTUR_EX = { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' };
const DOUBLE_EX = { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' };

const bold = mk({ upper: 0x1D400, lower: 0x1D41A, digit: 0x1D7CE });
const STYLES = [
  { name: 'Bold CAPS',        f: (s) => bold(String(s).toUpperCase()) },
  { name: 'Bold',             f: bold },
  { name: 'Bold Italic',      f: mk({ upper: 0x1D468, lower: 0x1D482, digit: 0x1D7CE }) },
  { name: 'Italic',           f: mk({ upper: 0x1D434, lower: 0x1D44E, ex: { h: 'ℎ' } }) },
  { name: 'Script',           f: mk({ upper: 0x1D49C, lower: 0x1D4B6, ex: SCRIPT_EX }) },
  { name: 'Bold Script',      f: mk({ upper: 0x1D4D0, lower: 0x1D4EA, digit: 0x1D7CE }) },
  { name: 'Fraktur',          f: mk({ upper: 0x1D504, lower: 0x1D51E, ex: FRAKTUR_EX }) },
  { name: 'Bold Fraktur',     f: mk({ upper: 0x1D56C, lower: 0x1D586, digit: 0x1D7CE }) },
  { name: 'Double-struck',    f: mk({ upper: 0x1D538, lower: 0x1D552, digit: 0x1D7D8, ex: DOUBLE_EX }) },
  { name: 'Sans',             f: mk({ upper: 0x1D5A0, lower: 0x1D5BA, digit: 0x1D7E2 }) },
  { name: 'Sans Bold',        f: mk({ upper: 0x1D5D4, lower: 0x1D5EE, digit: 0x1D7EC }) },
  { name: 'Sans Italic',      f: mk({ upper: 0x1D608, lower: 0x1D622, digit: 0x1D7E2 }) },
  { name: 'Sans Bold Italic', f: mk({ upper: 0x1D63C, lower: 0x1D656, digit: 0x1D7EC }) },
  { name: 'Monospace',        f: mk({ upper: 0x1D670, lower: 0x1D68A, digit: 0x1D7F6 }) },
  { name: 'Small Caps',       f: smallCaps },
  { name: 'Circled',          f: circled },
  { name: 'Wide',             f: mk({ upper: 0xFF21, lower: 0xFF41, digit: 0xFF10 }) },
];

const boldify = (s) => bold(s);

// *text* → fancy bold (WhatsApp ke bold markup jaisa). Mehfooz rules:
//   • "12*5*2" ya "5 * 3 * 2" (hisaab) nahi chhera jata
//   • @mention, link ya backtick wale hisse jaise hain waise rehte hain
function stylize(t) {
  if (typeof t !== 'string' || !t.includes('*')) return t;
  return t.replace(/(^|[\s(\[{>:—-])\*(?=\S)([^*\n]*?\S)\*(?=$|[\s).,!?:;\]}—-])/g, (all, pre, inner) => {
    if (/[@`]|:\/\//.test(inner)) return all;
    return pre + bold(inner);
  });
}

// Branding footer (sirf jahan munasib ho wahan lagayein)
function brandFooter(lead = '\n\n') {
  return `${lead}━━━━━━━━━━━━━━\n👑 ${bold('Owner')}: ${bold('Zaviyaar')}\n🤝 ${bold('Team')}: ${bold('313')}`;
}

module.exports = { STYLES, boldify, stylize, brandFooter };
