'use strict';
const assert = require('assert');
const registry = require('../core/engine-registry');

function baseSettings(overrides) {
  return Object.assign({
    provider: 'local',
    engineId: 'auto',
    chatModel: 'D:\\models\\qwen.gguf',
    embeddingModel: 'D:\\models\\embed.gguf',
    rerankModel: 'D:\\models\\rerank.gguf',
    remoteBase: '',
    remoteKey: '',
    remoteModel: '',
  }, overrides || {});
}

(async () => {
  const local = registry.get('llama-local');
  const remote = registry.get('openai-compat');
  assert(local, '必须注册本地 llama.cpp 引擎');
  assert(remote, '必须注册 OpenAI 兼容远程引擎');
  assert(local.roles.includes('chat') && local.roles.includes('embed') && local.roles.includes('rerank'), '本地引擎应声明生成/嵌入/重排角色');
  assert(remote.roles.includes('chat') && !remote.roles.includes('embed'), '远程引擎只承担生成，不冒充本地嵌入');
  assert(local.capabilities.contextAutoGrow === true, '本地引擎应声明自动扩窗能力');
  assert(remote.capabilities.offline === false, '远程引擎应明确不是离线');

  const l = registry.resolve(baseSettings(), { runtimeReady: true, runtimePath: 'llama-server.exe', localBase: 'http://127.0.0.1:18080' });
  assert.strictEqual(l.activeId, 'llama-local');
  assert.strictEqual(l.transport, 'local');
  assert.strictEqual(l.base, 'http://127.0.0.1:18080');
  assert.strictEqual(l.warnings.length, 0);

  const r = registry.resolve(baseSettings({ provider: 'remote', remoteBase: 'https://api.test/v1/', remoteModel: 'qwen3.5-9b', remoteKey: 'k' }), {});
  assert.strictEqual(r.activeId, 'openai-compat');
  assert.strictEqual(r.transport, 'remote');
  assert.strictEqual(r.base, 'https://api.test/v1');
  assert.strictEqual(r.model, 'qwen3.5-9b');
  assert.strictEqual(r.ready, true);

  const fallback = registry.resolve(baseSettings({ engineId: 'openai-compat', provider: 'remote' }), {});
  assert.strictEqual(fallback.activeId, 'llama-local');
  assert.strictEqual(fallback.fallback, true);
  assert(fallback.warnings.some(w => /远程地址/.test(w)), '没有远程地址时必须说明回退原因');

  const unknown = registry.resolve(baseSettings({ engineId: 'not-exist' }), {});
  assert.strictEqual(unknown.activeId, 'llama-local');
  assert.strictEqual(unknown.fallback, true);
  assert(unknown.warnings.some(w => /未知引擎/.test(w)), '未知引擎必须显式回退并告警');

  assert.strictEqual(registry.chatCompletionsUrl('https://api.test/v1'), 'https://api.test/v1/chat/completions');
  assert.strictEqual(registry.chatCompletionsUrl('https://api.test/v1/chat/completions'), 'https://api.test/v1/chat/completions');
  assert.strictEqual(registry.chatCompletionsUrl('https://api.test'), 'https://api.test/v1/chat/completions');
  assert.strictEqual(registry.modelsUrl('https://api.test/v1'), 'https://api.test/v1/models');
  assert.deepStrictEqual(registry.authHeaders(' k '), { Authorization: 'Bearer k' });
  assert.deepStrictEqual(registry.authHeaders(''), {});

  const localTarget = registry.requestTarget(baseSettings(), { localBase: 'http://127.0.0.1:18080' });
  assert.strictEqual(localTarget.remote, false);
  assert.strictEqual(localTarget.url, 'http://127.0.0.1:18080/v1/chat/completions');
  assert.strictEqual(localTarget.model, 'local');

  const remoteTarget = registry.requestTarget(baseSettings({ provider: 'remote', remoteBase: 'https://api.test/v1', remoteKey: 'k', remoteModel: 'm' }), {});
  assert.strictEqual(remoteTarget.remote, true);
  assert.strictEqual(remoteTarget.url, 'https://api.test/v1/chat/completions');
  assert.strictEqual(remoteTarget.model, 'm');
  assert.strictEqual(remoteTarget.headers.Authorization, 'Bearer k');

  const snap = registry.snapshot({ settings: baseSettings({ provider: 'remote', remoteBase: 'https://x/v1', remoteModel: 'm' }), runtimeReady: false });
  assert(snap.ok);
  assert.strictEqual(snap.active.activeId, 'openai-compat');
  assert.strictEqual(snap.engines.length, 2);
  assert.strictEqual(snap.engines.find(e => e.id === 'openai-compat').ready, true);
  assert.strictEqual(snap.engines.find(e => e.id === 'llama-local').ready, false);

  console.log('engine-registry ok');
})().catch(err => { console.error(err); process.exit(1); });
