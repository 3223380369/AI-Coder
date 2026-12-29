const fs = require('fs');
console.log('开始');
const ig = require('D:/codeagent/pc/tools/image_generate.js');
const ws = 'D:/codeagent/build/imgtimeout';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
global.fetch = (url, opts) => new Promise((resolve, reject) => {
  const sig = opts && opts.signal;
  if (sig) {
    if (sig.aborted) return reject(new Error('已中止'));
    sig.addEventListener('abort', () => reject(new Error('已中止')));
  }
});
(async () => {
  console.log('开始出图');
  const t0 = Date.now();
  const r = await ig.run({ prompt: 'a red apple', out: 'a.png', width: 512, height: 512 },
    { workspace: ws, settings: { imageFallback: true, imageFallbackKey: '', imageTimeoutSec: 12, imageInfoChartLocal: false } });
  console.log('设置等 12 秒 → 实际 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒后放弃');
  console.log('返回：' + String(r.output || '').slice(0, 80));
  process.exit(0);
})();
