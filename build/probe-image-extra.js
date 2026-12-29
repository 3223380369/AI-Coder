// 图片：在线兜底开关、兜底模型、兜底口令、画幅与固定尺寸开关
const fs = require('fs');
const path = require('path');
const WS = 'D:/codeagent/build/imgtest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let seen = [];
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  seen.push({ url: String(url), auth: (opts && opts.headers && opts.headers.authorization) || '' });
  return { ok: true, headers: { get: () => 'image/png' }, arrayBuffer: async () => png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) };
};

const tool = require('D:/codeagent/pc/tools/image_generate.js');
const base = { provider: 'local', imageEngine: 'pollinations', imageTimeoutSec: 30, imageMaxSide: 2048, imageMaxCount: 4, imageMaxSteps: 150 };

(async () => {
  let r = await tool.run({ prompt: '一条安静的小路', out: 'a.png', count: 3 }, { settings: Object.assign({}, base, { imageFallback: false }), workspace: WS });
  console.log('兜底关掉 → ' + (r.ok ? '居然出了图' : '拒绝：' + String(r.output).slice(0, 50)) + '，联网请求 ' + seen.length + ' 次');

  seen = [];
  r = await tool.run({ prompt: '一条安静的小路', out: 'b.png', count: 3 }, { settings: Object.assign({}, base, { imageFallback: true, imageFallbackModel: 'turbo-x', imageFallbackKey: 'k-9' }), workspace: WS });
  console.log('兜底打开+模型turbo-x+口令 → 出图 ' + (r.ok ? '成功' : '失败') + '，请求 ' + seen.length + ' 次');
  console.log('  地址里带模型：' + (seen[0] && seen[0].url.includes('model=turbo-x')));
  console.log('  请求头带口令：' + (seen[0] && seen[0].auth));

  const size = require('D:/codeagent/pc/core/image-size.js');
  const s1 = size.choose(Object.assign({}, base, { imageAspect: '16:9', imageLocalAutoSize: true, imageLocalWidth: 512, imageLocalHeight: 512 }), {});
  console.log('画幅设 16:9 → 算出 ' + s1.width + '×' + s1.height);
  const s2 = size.choose(Object.assign({}, base, { imageAspect: '1:1', imageLocalAutoSize: false, imageLocalWidth: 640, imageLocalHeight: 384 }), {});
  console.log('固定尺寸开关关掉 → 用设置里的 ' + s2.width + '×' + s2.height);
})();
