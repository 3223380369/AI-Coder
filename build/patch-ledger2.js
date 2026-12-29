const fs = require('fs');
const p = 'D:/codeagent/build/settings-ledger.js';
let t = fs.readFileSync(p, 'utf8');
const add = [
  "  readPageChars: '实测：不限一次返回 1670 字；设 300 字一次返回 322 字、下一页从第 15 行起',",
  "  videoMaxScenes: '实测：给 5 张图、上限设 2，成片只用前 2 张',",
  "  imageInfoChartLocal: '实测：开着时中文信息图本地排版直接出图；关掉就交给扩散引擎',",
].join('\n');
t = t.replace('  rerankCtx:', add + '\n  rerankCtx:', 1);
fs.writeFileSync(p, t);
console.log('ok');
