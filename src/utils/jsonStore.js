'use strict';
// Chhota JSON store (scores, tasbih, city...). DATA_DIR (Railway Volume) mein save hota hai.
const fs = require('fs');
const path = require('path');
const DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const cache = {}; const timers = {};
const file = (n) => path.join(DIR, `${n}.json`);

function load(name, def = {}) {
  if (cache[name] !== undefined) return cache[name];
  try { cache[name] = JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch (_) { cache[name] = def; }
  return cache[name];
}
function save(name) {
  clearTimeout(timers[name]);
  timers[name] = setTimeout(() => {
    try {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(file(name) + '.tmp', JSON.stringify(cache[name]));
      fs.renameSync(file(name) + '.tmp', file(name));
    } catch (_) { /* disk na ho to bhi bot na ruke */ }
  }, 1500);
}
module.exports = { load, save };
