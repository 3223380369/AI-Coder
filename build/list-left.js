const fs = require('fs');
const { DEFAULTS } = require('D:/codeagent/pc/core/settings-schema');
const src = fs.readFileSync('D:/codeagent/build/settings-ledger.js', 'utf8');
const testedBlock = src.slice(src.indexOf('const TESTED'), src.indexOf('\n};', src.indexOf('const TESTED')));
const tested = new Set([...testedBlock.matchAll(/^\s{2}([A-Za-z0-9_]+)\s*:/gm)].map(m => m[1]));
let runtime = {};
try {
  const d = JSON.parse(fs.readFileSync('D:/codeagent/build/readlog2.json', 'utf8'));
  for (const keys of Object.values(d)) for (const k of Object.keys(keys)) runtime[k] = true;
} catch (_) {}
const left = Object.keys(DEFAULTS).filter(k => !tested.has(k) && !runtime[k]);
console.log('剩余 ' + left.length + ' 项：');
console.log(left.join('、'));
