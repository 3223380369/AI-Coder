'use strict';

// 统一推理引擎注册表。目标不是再包一层 HTTP，而是把“谁在推理、能做什么、
// 需要什么配置、当前是否可用”变成可声明、可查询的契约。
// 智能体只依赖角色和能力，不依赖某个具体后端。

const path = require('path');

const registry = new Map();
const VALID_ROLES = new Set(['chat', 'embed', 'rerank', 'vision', 'asr', 'tts', 'image', 'video', 'music']);

function asString(value) { return typeof value === 'string' ? value.trim() : ''; }

function trimBase(base) {
  return asString(base).replace(/\/+$/, '');
}

function chatCompletionsUrl(base) {
  const b = trimBase(base);
  if (!b) return '';
  if (/\/chat\/completions$/i.test(b)) return b;
  if (/\/v\d+$/i.test(b)) return b + '/chat/completions';
  return b + '/v1/chat/completions';
}

function modelsUrl(base) {
  const b = trimBase(base);
  if (!b) return '';
  if (/\/models$/i.test(b)) return b;
  if (/\/v\d+$/i.test(b)) return b + '/models';
  return b + '/v1/models';
}

function authHeaders(key) {
  const k = asString(key);
  return k ? { Authorization: 'Bearer ' + k } : {};
}

function normalizeCapabilities(caps) {
  const c = caps || {};
  const out = {};
  for (const [k, v] of Object.entries(c)) {
    if (v === undefined || v === null) continue;
    out[k] = v;
  }
  return out;
}

function define(spec) {
  if (!spec || !spec.id) throw new Error('引擎缺少 id');
  const roles = Array.isArray(spec.roles) ? spec.roles.filter(r => VALID_ROLES.has(r)) : [];
  if (!roles.length) throw new Error('引擎缺少有效角色：' + spec.id);
  const item = {
    id: String(spec.id),
    label: String(spec.label || spec.id),
    vendor: String(spec.vendor || ''),
    transport: spec.transport === 'remote' ? 'remote' : 'local',
    roles,
    capabilities: normalizeCapabilities(spec.capabilities),
    description: String(spec.description || ''),
    configHint: String(spec.configHint || ''),
    _ready: typeof spec.ready === 'function' ? spec.ready : null,
    _detail: typeof spec.detail === 'function' ? spec.detail : null,
    _base: typeof spec.base === 'function' ? spec.base : null,
    _model: typeof spec.model === 'function' ? spec.model : null,
  };
  registry.set(item.id, item);
  return item;
}

function get(id) { return registry.get(String(id || '')) || null; }

function descriptors() { return Array.from(registry.values()); }

function describe(engine, ctx) {
  const c = ctx || {};
  const settings = c.settings || {};
  const ready = engine._ready ? !!engine._ready({ settings, context: c }) : false;
  const detail = engine._detail ? engine._detail({ settings, context: c }) : {};
  return {
    id: engine.id,
    label: engine.label,
    vendor: engine.vendor,
    transport: engine.transport,
    roles: engine.roles.slice(),
    capabilities: Object.assign({}, engine.capabilities),
    description: engine.description,
    configHint: engine.configHint,
    ready,
    detail: detail && typeof detail === 'object' ? detail : {},
    base: engine._base ? engine._base({ settings, context: c }) : '',
    model: engine._model ? engine._model({ settings, context: c }) : '',
  };
}

function list(ctx) {
  return descriptors().map(e => describe(e, ctx));
}

function pickId(settings, ctx) {
  const s = settings || {};
  const explicit = asString(s.engineId);
  if (explicit && explicit !== 'auto') return { id: explicit, reason: 'settings.engineId' };
  const provider = asString(s.provider);
  if (provider === 'remote') return { id: 'openai-compat', reason: 'settings.provider=remote' };
  return { id: 'llama-local', reason: provider ? 'settings.provider=' + provider : '默认本地引擎' };
}

function resolve(settings, ctx) {
  const c = ctx || {};
  const s = settings || {};
  const picked = pickId(s, c);
  const chosen = get(picked.id);
  const warnings = [];
  let engine = chosen;
  let fallback = false;

  if (!engine) {
    engine = get('llama-local');
    fallback = true;
    warnings.push('未知引擎 ' + picked.id + '，回退到本地 llama.cpp');
  }
  if (engine && engine.id === 'openai-compat' && !trimBase(s.remoteBase)) {
    engine = get('llama-local');
    fallback = true;
    warnings.push('已选择远程引擎，但没有填写远程地址；本次回退到本地 llama.cpp');
  }
  if (engine && engine.id === 'llama-local' && !s.chatModel) {
    warnings.push('没有选择本地 GGUF 模型，本地引擎还不能启动');
  }
  const d = describe(engine, Object.assign({}, c, { settings: s }));
  return Object.assign(d, {
    selectedId: picked.id,
    activeId: engine.id,
    fallback,
    warnings,
    selectionReason: picked.reason,
  });
}

function rolesOf(engine) { return engine ? engine.roles.slice() : []; }

function supports(engine, capability) {
  return !!(engine && engine.capabilities && engine.capabilities[capability]);
}

function requestTarget(settings, opts) {
  const s = settings || {};
  const o = opts || {};
  const r = resolve(s, o);
  if (r.transport === 'remote') {
    return {
      engine: r,
      base: r.base,
      url: chatCompletionsUrl(r.base),
      model: r.model || asString(s.remoteModel) || 'remote',
      headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders(s.remoteKey)),
      remote: true,
    };
  }
  const base = asString(o.localBase) || asString(s.localBase);
  return {
    engine: r,
    base,
    url: chatCompletionsUrl(base),
    model: 'local',
    headers: { 'Content-Type': 'application/json' },
    remote: false,
  };
}

// 本地引擎：现有 llama.cpp 服务，负责生成、嵌入、重排和 mmproj 视觉输入。
define({
  id: 'llama-local',
  label: '本地 llama.cpp',
  vendor: 'ggml-org / llama.cpp',
  transport: 'local',
  roles: ['chat', 'embed', 'rerank', 'vision'],
  capabilities: {
    streaming: true,
    tools: true,
    thinking: 'chat-template',
    reasoningEffort: 'chat-template',
    embeddings: true,
    reranking: true,
    vision: 'mmproj',
    contextAutoGrow: true,
    gpuOffload: 'runtime-probe',
    offline: true,
    download: true,
  },
  description: '当前内置运行时。单一进程可按角色启动，性能不设人为上限；有 CUDA/Vulkan 运行时才自动全 offload。',
  configHint: '在「模型」里选择 GGUF；GPU 层数、线程、批大小都在「推理参数」里可覆盖。',
  ready({ settings, context }) {
    const c = context || {};
    return !!(c.runtimePath || c.runtimeReady);
  },
  base({ settings, context }) { return asString((context || {}).localBase); },
  model({ settings }) { return asString((settings || {}).chatModel) ? path.basename(settings.chatModel) : ''; },
  detail({ settings, context }) {
    const c = context || {};
    const loaded = c.localInfo || {};
    return {
      runtimePath: asString(c.runtimePath),
      modelPath: asString((settings || {}).chatModel),
      loaded: !!loaded.alive,
      port: Number(loaded.port) || 0,
      nCtx: Number(loaded.nCtx) || 0,
      gpu: c.gpu || null,
      rolesReady: {
        chat: !!(settings || {}).chatModel,
        embed: !!(settings || {}).embeddingModel,
        rerank: !!(settings || {}).rerankModel,
        vision: !!((settings || {}).chatModel && (settings || {}).mmproj),
      },
    };
  },
});

// 远程引擎：OpenAI 兼容 /v1/chat/completions。只承担生成，工具循环仍在本地。
define({
  id: 'openai-compat',
  label: 'OpenAI 兼容远程',
  vendor: 'OpenAI-compatible API',
  transport: 'remote',
  roles: ['chat'],
  capabilities: {
    streaming: true,
    tools: 'provider-dependent',
    thinking: 'provider-dependent',
    reasoningEffort: 'provider-dependent',
    embeddings: false,
    reranking: false,
    vision: 'provider-dependent',
    contextAutoGrow: false,
    gpuOffload: 'remote',
    offline: false,
    download: false,
  },
  description: '把本地智能体的生成层换成任意 OpenAI 兼容端点；文件、命令、检索和记忆仍在本机执行。',
  configHint: '填写 /v1 基址、Key 和模型名；远程端点不提供本地嵌入/重排时，知识库继续走本地小模型。',
  ready({ settings }) {
    return !!trimBase((settings || {}).remoteBase);
  },
  base({ settings }) { return trimBase((settings || {}).remoteBase); },
  model({ settings }) { return asString((settings || {}).remoteModel); },
  detail({ settings }) {
    const s = settings || {};
    return {
      base: trimBase(s.remoteBase),
      model: asString(s.remoteModel),
      hasKey: !!asString(s.remoteKey),
      chatUrl: chatCompletionsUrl(s.remoteBase),
      modelsUrl: modelsUrl(s.remoteBase),
      localExecution: true,
      rolesReady: { chat: !!(trimBase(s.remoteBase) && asString(s.remoteModel)) },
    };
  },
});

function snapshot(ctx) {
  const c = ctx || {};
  const settings = c.settings || {};
  const engines = list(Object.assign({}, c, { settings }));
  const active = resolve(settings, c);
  return {
    ok: true,
    active: active,
    engines,
    settings: {
      engineId: asString(settings.engineId) || 'auto',
      provider: asString(settings.provider) || 'local',
    },
  };
}

module.exports = {
  VALID_ROLES, define, get, list, describe, resolve, snapshot,
  rolesOf, supports, requestTarget, trimBase, chatCompletionsUrl, modelsUrl, authHeaders,
};
