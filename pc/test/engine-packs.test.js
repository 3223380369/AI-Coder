'use strict';

// GPU 包管理单测：只操作临时目录，不触发真实下载。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const temp = path.join(os.tmpdir(), 'aider-pack-test-' + Date.now() + '-' + Math.random().toString(16).slice(2));
fs.mkdirSync(temp, { recursive: true });
process.env.AICODER_PACK_DIR = temp;
const packs = require('../core/engine-packs');

try {
  const all = packs.list({ runtimeDir: '' }).packs;
  assert(Array.isArray(all) && all.length >= 3, 'Windows 上应至少列出 CPU / Vulkan / CUDA / ROCm 中 3 个可用包');
  assert.strictEqual(all[0].id, 'cpu');
  const vulkan = all.find(x => x.id === 'vulkan-b13412');
  assert.strictEqual(vulkan.sha256.length, 64, 'Vulkan 包必须带完整 SHA256');
  assert(vulkan.size > 0, 'Vulkan 包必须有官方大小');
  const cuda = packs.PACKS.find(x => x.id === 'cuda-b13412');
  assert(cuda.cudart && cuda.cudart.sha256.length === 64, 'CUDA 包必须带 cudart 校验');

  const fake = path.join(temp, 'vulkan-b13412');
  fs.mkdirSync(path.join(fake, 'llama'), { recursive: true });
  fs.writeFileSync(path.join(fake, 'llama', 'llama-server.exe'), 'fake');
  fs.writeFileSync(path.join(fake, 'pack.json'), JSON.stringify({
    id: 'vulkan-b13412', backend: 'vulkan', archiveSha256: vulkan.sha256,
    installedAt: new Date().toISOString(), exeSha256: '0'.repeat(64),
  }));
  const listed = packs.list({ runtimeDir: '' }).packs.find(x => x.id === 'vulkan-b13412');
  assert.strictEqual(listed.installed, true, '临时安装目录应被识别为已安装');
  assert.strictEqual(listed.status, 'installed');

  const act = packs.activate('vulkan-b13412');
  assert.strictEqual(path.resolve(act.runtimeDir), path.resolve(fake), '激活应返回运行时目录');
  assert.strictEqual(act.gpuBackend, 'vulkan');
  assert.strictEqual(packs.activePackId({ runtimeDir: fake }), 'vulkan-b13412');

  const active = packs.list({ runtimeDir: fake }).packs.find(x => x.id === 'vulkan-b13412');
  assert.strictEqual(active.status, 'active');

  packs.remove('vulkan-b13412');
  assert.strictEqual(fs.existsSync(fake), false, '删除后目录应消失');

  console.log('engine-packs.test OK');
} finally {
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) {}
  delete process.env.AICODER_PACK_DIR;
}
