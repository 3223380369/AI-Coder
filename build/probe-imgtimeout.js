// 在线出图的等待上限：把网络请求换成“永不返回”，看它按设置多少秒放弃
const ig = require('D:/codeagent/pc/tools/image_generate.js');
const ws = 'D:/codeagent/build/imgtimeout';
require('fs').rmSync(ws, { recursive: true, force: true });
require('fs').mkdirSync(ws, { recursive: true });
const realFetch = global.fetch;
global.fetch = (url, opts) => new Promise((resolve, reject) => {
  const sig = opts && opts.signal;
  if (sig) sig.addEventListener('abort', () => reject(new Error('被中止')));
});
(async () => {
  const t0 = Date.now();
  const r = await ig.run({ prompt: 'a red apple', out: 'a.png', width: 512, height: 512 },
    { workspace: ws, settings: { imageFallback: true, imageFallbackKey: '', imageTimeoutSec: 12, imageInfoChartLocal: false } });
  const sec = (Date.now() - t0) / 1000;
  console.log('设置等 12 秒 → 实际 ' + sec.toFixed(1) + ' 秒后放弃');
  console.log('返回：' + String(r.output || '').slice(0, 60));
  global.fetch = realFetch;
})();
