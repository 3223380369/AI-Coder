// 运行期“谁读了哪项设置、读到的值是什么”探针（第三版）
// 过滤掉整份复制（Object.assign 这种），只记录真正的消费读取
const fs = require('fs');
const { app } = require('electron');

const P = 'D:/codeagent/pc/';
const LABEL = 'D:/codeagent/build/label.txt';
const OUT = 'D:/codeagent/build/readlog2.json';

app.commandLine.appendSwitch('remote-debugging-port', '9225');

const store = require(P + 'core/store');
const orig = store.getSettings;
const data = {};
let label = '启动';

function short(v) {
  if (typeof v === 'object' && v !== null) return JSON.stringify(v).slice(0, 100);
  return v;
}

store.getSettings = function () {
  const real = orig.apply(this, arguments);
  return new Proxy(real, {
    get(t, k) {
      if (typeof k !== 'string' || !(k in t)) return t[k];
      const st = String(new Error().stack || '');
      // 整份复制不算“有人消费”
      if (/Object\.assign/.test(st)) return t[k];
      const bucket = data[label] || (data[label] = {});
      const row = bucket[k] || (bucket[k] = { n: 0, val: short(t[k]) });
      row.n++;
      row.val = short(t[k]);
      if (!row.stack) {
        const frames = st.split('\n').map((x) => x.trim()).filter((x) => /D:[\\/]codeagent/.test(x));
        row.stack = frames.slice(0, 2).join(' | ').slice(0, 200);
      }
      return t[k];
    },
  });
};

setInterval(() => {
  try { const t = fs.readFileSync(LABEL, 'utf8').trim(); if (t) label = t; } catch (_) {}
}, 300);
setInterval(() => {
  try { fs.writeFileSync(OUT, JSON.stringify(data), 'utf8'); } catch (_) {}
}, 1200);

require(P + 'main.js');
