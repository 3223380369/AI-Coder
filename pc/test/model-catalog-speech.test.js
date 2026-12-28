'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const catalog = require('../core/model-catalog');

const ids = ['qwen3-asr-1.7b-q8', 'qwen3-asr-0.6b-q8', 'qwen3-tts-1.7b-customvoice-q8', 'ace-step-1.5-turbo-q8', 'ace-music-v1-flash-q4'];
const seen = new Set();
for (const id of ids) {
  const p = catalog.get(id);
  assert(p, '缺少模型包：' + id);
  assert(!seen.has(p.id), '模型包 id 重复：' + p.id);
  seen.add(p.id);
  assert.strictEqual(p.runtime, 'audio.cpp', id + ' 必须走 audio.cpp');
  assert(p.engineFamily, id + ' 缺少 engineFamily');
  assert(p.files && p.files.length === 1, id + ' 应为单文件包');
  const f = p.files[0];
  assert(/^https:\/\//.test(f.url), id + ' 下载地址必须是 https');
  assert(/^[a-f0-9]{64}$/.test(f.sha256), id + ' SHA256 格式不对');
  assert(f.size > 1024 * 1024 * 1024, id + ' 大小异常');
  assert.strictEqual(f.sizeGB, p.sizeGB, id + ' 包大小与文件大小不一致');
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-coder-speech-catalog-'));
const name = 'exact-test.gguf';
const size = 2 * 1024 * 1024;
const pack = {
  id: 'exact-test',
  title: 'Exact Test',
  role: 'asr',
  files: [{ name, size, sha256: 'a'.repeat(64), url: 'https://example.com/x.gguf' }],
};
try {
  fs.writeFileSync(path.join(dir, name), Buffer.alloc(size));
  const ok = catalog.listWith([pack], [dir], fs)[0];
  assert.strictEqual(ok.files[0].installed, true, '精确大小应识别为已安装');
  assert.strictEqual(ok.files[0].displayName, path.basename(ok.files[0].path), '文件名应从真实路径动态取 basename');
  assert.strictEqual(ok.files[0].displayName, name, '动态文件名要与真实文件一致');

  fs.truncateSync(path.join(dir, name), size - 1024 * 1024);
  const bad = catalog.listWith([pack], [dir], fs)[0];
  assert.strictEqual(bad.files[0].installed, false, '半截文件不能显示为已安装');
  console.log('model-catalog-speech PASS');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
