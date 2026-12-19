'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const roleMatrix = require('../core/role-matrix');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'role-matrix-'));
const model = path.join(dir, 'vision.gguf');
const mmproj = path.join(dir, 'vision-mmproj.gguf');
fs.writeFileSync(model, Buffer.alloc(123, 1));
fs.writeFileSync(mmproj, Buffer.alloc(45, 2));

(async () => {
  const settings = {
    visionModel: model,
    visionMmproj: mmproj,
    visionCtx: 0,
    visionPort: 18083,
    chatModel: model,
    auxModel: model,
    auxMmproj: mmproj,
    ttsEngine: 'auto',
    ttsLocalModelDir: path.join(dir, 'no-tts'),
    asrLocalModelDir: path.join(dir, 'no-asr'),
    musicGenUrl: '',
    provider: 'local',
  };
  const r = roleMatrix.list(settings, { engine: { activeId: 'llama-local', label: '本地 llama.cpp', transport: 'local' } });
  assert.strictEqual(r.total, 14);
  const coder = r.roles.find(x => x.id === 'coder');
  assert.strictEqual(coder.status, 'unconfigured');
  assert.strictEqual(coder.fallback.role, 'main');
  const coderReady = roleMatrix.list(Object.assign({}, settings, { coderModel: model, coderPort: 18087 }));
  const cr = coderReady.roles.find(x => x.id === 'coder');
  assert.strictEqual(cr.status, 'ready');
  assert.strictEqual(cr.port, 18087);
  const vision = r.roles.find(x => x.id === 'vision');
  assert.strictEqual(vision.status, 'ready');
  assert.strictEqual(vision.bytes, 123);
  assert.strictEqual(vision.mmBytes, 45);
  assert.strictEqual(vision.hashable, true);
  assert.strictEqual(vision.mmHashable, true);

  const search = r.roles.find(x => x.id === 'search');
  assert.strictEqual(search.engine, '');
  assert.strictEqual(search.mmSizeText, '');

  const tts = r.roles.find(x => x.id === 'tts');
  assert.strictEqual(tts.status, 'system');
  assert.strictEqual(tts.fallback.role, 'system');

  const musicgen = r.roles.find(x => x.id === 'musicgen');
  assert.strictEqual(musicgen.status, 'unconfigured');

  const image = r.roles.find(x => x.id === 'image');
  assert.strictEqual(image.status, 'api-ready');
  assert.match(image.note, /pollinations/);
  const video = r.roles.find(x => x.id === 'video');
  assert.strictEqual(video.status, 'system');
  assert.match(video.note, /分镜/);
  const noImage = roleMatrix.list(Object.assign({}, settings, { imageEngine: 'sdwebui', imageApiUrl: '', imageFallback: false }));
  assert.strictEqual(noImage.roles.find(x => x.id === 'image').status, 'missing-config');

  const missing = roleMatrix.list(Object.assign({}, settings, { visionModel: path.join(dir, 'missing.gguf') }));
  const vm = missing.roles.find(x => x.id === 'vision');
  assert.strictEqual(vm.status, 'missing');
  assert.match(vm.warnings.join(''), /不存在/);

  const noMm = roleMatrix.list(Object.assign({}, settings, { visionMmproj: '' }));
  const nm = noMm.roles.find(x => x.id === 'vision');
  assert.strictEqual(nm.status, 'warning');
  assert.match(nm.warnings.join(''), /mmproj/);

  const api = roleMatrix.list(Object.assign({}, settings, { ttsEngine: 'api', ttsApiUrl: 'http://127.0.0.1/v1/audio/speech', musicGenUrl: 'http://127.0.0.1/music' }));
  assert.strictEqual(api.roles.find(x => x.id === 'tts').status, 'api-ready');
  assert.strictEqual(api.roles.find(x => x.id === 'musicgen').status, 'api-ready');

  const remote = roleMatrix.list(Object.assign({}, settings, { provider: 'remote', remoteModel: 'remote-x' }), { engine: { activeId: 'openai-compat', label: 'OpenAI 兼容远程', transport: 'remote' } });
  const main = remote.roles.find(x => x.id === 'main');
  assert.strictEqual(main.engineId, 'openai-compat');
  assert.strictEqual(main.transport, 'remote');

  const hash = await roleMatrix.hash(settings, 'vision', 'model');
  assert.strictEqual(hash.sha256, crypto.createHash('sha256').update(fs.readFileSync(model)).digest('hex').toUpperCase());

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('role-matrix ok');
})().catch(err => {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
  console.error(err && err.stack || err);
  process.exit(1);
});
