'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { DEFAULTS } = require('../core/settings-schema');
const store = require('../core/store');
const download = require('../tools/download_file');
const media = require('../core/media');
const models = require('../core/models');

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-limits-'));
  store.init({ getPath: () => path.join(root, 'data') });
  const ws = path.join(root, 'ws');
  fs.mkdirSync(ws, { recursive: true });

  // 新增的可调上限必须有真实默认值，避免运行时再出现写死的 100MB / 2 万字。
  for (const key of ['downloadTimeoutSec', 'downloadReserveMb', 'modelDownloadIdleSec', 'toolFallbackChars', 'toolPackTimeoutSec',
    'researchPageChars', 'researchFetchChars', 'researchSnippetChars', 'ttsMaxChars', 'ttsTimeoutSec']) {
    assert.ok(Object.prototype.hasOwnProperty.call(DEFAULTS, key), '缺少设置项 ' + key);
  }
  assert.strictEqual(Number(DEFAULTS.downloadTimeoutSec), 0, '下载总超时应默认不限');
  assert.strictEqual(Number(DEFAULTS.ttsMaxChars), 0, '朗读字数应默认不限');

  // 线程策略：0=智能，-1=全部逻辑核，正数按用户值；不允许把性能锁死在物理核+2。
  const logical = os.cpus().length;
  assert.strictEqual(models.resolveThreads(-1), logical, '负值应表示全部逻辑核');
  assert.strictEqual(models.resolveThreads(6), 6, '正数应原样生效');
  assert.ok(models.resolveThreads(0) >= 1, '0 应回退到智能策略');

  // 上下文/GPU 后端必须动态：用户值优先，0 才自动推荐；纯 CPU 后端不能假装能 offload。
  assert.strictEqual(models.effectiveCtx({ ctx: 4096, chatModel: '' }, 16384), 4096, '用户 ctx 应原样生效');
  assert.ok(models.effectiveCtx({ ctx: 0, chatModel: '' }, 2048) >= 2048, '0 应回退到动态/兜底值');
  assert.strictEqual(models.effectiveGpuLayers(3), 3, '正数 GPU 层应原样生效');
  assert.strictEqual(models.effectiveGpuLayers(0), 0, '0 应保持 CPU');
  assert.strictEqual(typeof models.backendInfo().available, 'boolean', '后端探测应返回可用性');

  // 本地 HTTP 服务验证：未设置上限时，300KB 文件应按磁盘余量正常落盘。
  const payload = Buffer.alloc(300 * 1024);
  for (let i = 0; i < payload.length; i++) payload[i] = i % 251;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': payload.length });
    res.end(payload);
  });
  const port = await listen(server);
  try {
    const settings = Object.assign({}, DEFAULTS, { downloadCapMb: 0, downloadTimeoutSec: 0, downloadReserveMb: 0 });
    const ok = await download.run({ url: 'http://127.0.0.1:' + port + '/blob.bin', path: 'blob.bin' }, { workspace: ws, settings });
    assert.strictEqual(ok.ok, true, ok.output);
    assert.strictEqual(fs.statSync(path.join(ws, 'blob.bin')).size, payload.length);

    const noRoom = await download.run({ url: 'http://127.0.0.1:' + port + '/blob.bin', path: 'blocked.bin' }, { workspace: ws, settings: Object.assign({}, settings, { downloadReserveMb: 999999999 }) });
    assert.strictEqual(noRoom.ok, false, '磁盘预留应能阻止下载');
    assert.ok(/磁盘余量不足/.test(noRoom.output), noRoom.output);
  } finally {
    server.close();
  }

  // 朗读上限由设置控制：默认 0 不限，设置为正数时按设置拒绝。
  store.saveSettings({ ttsMaxChars: 5, ttsTimeoutSec: 10 });
  let capped = '';
  try { await media.tts('123456', path.join(ws, 'too-long.wav'), {}); } catch (e) { capped = e.message; }
  assert.ok(/朗读上限 5 字/.test(capped), '朗读上限未生效：' + capped);
  store.saveSettings({ ttsMaxChars: 0, ttsTimeoutSec: 600 });

  console.log('runtime limits checks passed: download cap/timeout/reserve + tts cap');
})().catch(e => { console.error(e); process.exit(1); });
