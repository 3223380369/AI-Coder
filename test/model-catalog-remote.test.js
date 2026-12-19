'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const catalog = require('../core/model-catalog');
const remote = require('../core/model-catalog-remote');

function pack(overrides) {
  return Object.assign({
    id: 'remote-test-q4',
    title: 'Remote Test Q4',
    role: 'main',
    family: 'Remote Test',
    tier: 'GPU 24GB',
    why: 'remote catalog test',
    files: [{
      name: 'Remote-Test-Q4.gguf',
      size: 123456,
      sha256: 'a'.repeat(64),
      repo: 'example/remote-test',
      revision: '0123456789abcdef',
      path: 'Remote-Test-Q4.gguf',
      url: 'http://127.0.0.1:1/model.gguf',
    }],
  }, overrides || {});
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-coder-catalog-'));
  let mode = 'ok';
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits++;
    if (mode === 'invalid') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ packs: [pack({ files: [{ name: 'bad.gguf', size: 1, sha256: 'not-a-hash', url: 'http://x' }] })] }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ version: 1, packs: [pack({ files: [{ name: 'Remote-Test-Q4.gguf', size: 123456, sha256: 'a'.repeat(64), repo: 'example/remote-test', revision: '0123456789abcdef', path: 'Remote-Test-Q4.gguf', url: 'http://127.0.0.1:' + server.address().port + '/model.gguf' }] })] }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + server.address().port + '/catalog.json';

  const base = await remote.load({ fallback: catalog.PACKS, cacheDir: dir });
  assert.strictEqual(base.source, 'builtin');

  const first = await remote.load({ url, cacheDir: dir, fallback: catalog.PACKS, force: true, ttlSec: 3600 });
  assert.strictEqual(first.source, 'remote');
  assert.strictEqual(hits, 1);
  assert(first.packs.some(p => p.id === 'remote-test-q4'));
  assert(fs.existsSync(path.join(dir, 'model-catalog-cache.json')));

  const cached = await remote.load({ url, cacheDir: dir, fallback: catalog.PACKS, ttlSec: 3600 });
  assert.strictEqual(cached.source, 'cache');
  assert.strictEqual(hits, 1, 'TTL 内不应再次联网');

  mode = 'invalid';
  const fallback = await remote.load({ url, cacheDir: dir, fallback: catalog.PACKS, force: true, ttlSec: 3600 });
  assert.strictEqual(fallback.source, 'stale-cache');
  assert(fallback.error, '应记录失败原因');
  assert(fallback.packs.some(p => p.id === 'remote-test-q4'), '失败时应使用旧缓存');
  assert.strictEqual(hits, 2);

  assert.throws(() => remote.validatePayload({ packs: [pack(), pack()] }), /重复/);
  assert.throws(() => remote.validatePayload({ packs: [pack({ files: [{ name: 'x.gguf', size: 1, sha256: 'bad', url: 'ftp://x' }] })] }), /SHA256/);
  const withRuntime = remote.validatePayload({ packs: [pack({ runtime: 'audio.cpp', engineFamily: 'qwen3_asr' })] })[0];
  assert.strictEqual(withRuntime.runtime, 'audio.cpp', '远程目录不能丢掉运行时');
  assert.strictEqual(withRuntime.engineFamily, 'qwen3_asr', '远程目录不能丢掉模型家族');
  console.log('model-catalog-remote PASS');
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
})().catch(err => { console.error(err); process.exit(1); });
