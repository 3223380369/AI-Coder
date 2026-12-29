const fs = require('fs');
const path = require('path');
const ws = 'D:/codeagent/build/imgtimeout-ws';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });

// 把网络换成一个“永不回话、只听中止信号”的桩，专门看程序会不会到点放弃
global.fetch = (url, opts) => new Promise((_, reject) => {
  const sig = opts && opts.signal;
  if (!sig) return;
  if (sig.aborted) return reject(sig.reason);
  sig.addEventListener('abort', () => reject(sig.reason || new Error('已中止')));
});

const tool = require('D:/codeagent/pc/tools/image_generate.js');
const store = require('D:/codeagent/pc/core/store.js');
const base = store.getSettingsPlain ? store.getSettingsPlain() : store.getSettings();

(async () => {
  for (const sec of [10, 25]) {
    const settings = Object.assign({}, base, {
      imageTimeoutSec: sec,
      imageLocalModelDir: '',
      imageLocalModel: '',
      imageEngine: 'pollinations',
      imageFallbackKey: '', imageFallback: true,
      imageApiUrl: '',
      imageSize: '512x512',
    });
    const t0 = Date.now();
    let r;
    try {
      r = await tool.run({ prompt: '一只橘猫坐在窗台上', size: '512x512' }, { workspace: ws, settings });
    } catch (e) {
      r = { ok: false, output: '抛错：' + e.message };
    }
    console.log('超时设 ' + sec + ' 秒 → 用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒；'
      + String(r && r.output || '').split('\n')[0].slice(0, 90));
  }
})();

