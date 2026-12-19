'use strict';

const assert = require('assert');
const catalog = require('../core/model-catalog');

const pack = catalog.get('wan21-t2v-13b-q8');
assert(pack, '必须存在 Wan2.1 T2V 1.3B 视频包');
assert.strictEqual(pack.role, 'video');
assert.strictEqual(pack.runtime, 'sd.cpp');
assert.strictEqual(pack.engineFamily, 'wan');
assert.strictEqual(pack.files.length, 3, '视频包必须包含扩散模型、VAE、文本编码器');
const byKind = Object.fromEntries(pack.files.map(f => [f.kind, f]));
assert(byKind.diffusion, '缺扩散模型');
assert(byKind.vae, '缺 VAE');
assert(byKind.textEncoder, '缺文本编码器');
for (const f of pack.files) {
  assert(/^[a-f0-9]{64}$/.test(f.sha256), f.name + ' 必须有 SHA256');
  assert(f.size > 0, f.name + ' 必须有精确大小');
  assert(/^https:\/\//.test(f.url), f.name + ' 必须是 HTTPS 下载地址');
  assert(/^[a-f0-9]{40}$/.test(f.revision || ''), f.name + ' 必须钉到具体提交，不能跟 master/main 漂移');
  assert(f.url.includes(f.revision), f.name + ' 下载地址里必须带同一个提交号');
  assert(!/\/(master|main)\//.test(f.url), f.name + ' 地址里不能再出现 master/main');
}
assert.strictEqual(pack.files.reduce((n, f) => n + f.size, 0), 5496104704, '三件套总字节数必须固定');

console.log('model-catalog-video PASS');
