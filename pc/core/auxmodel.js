'use strict';

// 专用子模型服务：媒体理解、联网规划、视觉读取、语音转写、翻译、音乐理解各自一个槽位。
// 只有对应角色填了模型才启动；端口/上下文/超时全部按角色独立设置，0 表示按模型原生能力自动推导。
const fs = require('fs');
const http = require('http');
const { LlamaService, modelProfile } = require('./models');

const slots = {
  media: { service: null, key: '', starting: null },
  search: { service: null, key: '', starting: null },
  vision: { service: null, key: '', starting: null },
  asr: { service: null, key: '', starting: null },
  translate: { service: null, key: '', starting: null },
  coder: { service: null, key: '', starting: null },
  music: { service: null, key: '', starting: null },
};

const ROLE_SPEC = {
  media: {
    modelKey: 'auxModel', mmprojKey: 'auxMmproj', ctxKey: 'auxCtx', portKey: 'auxPort',
    timeoutKey: 'auxTimeoutSec', loadKey: 'auxLoadTimeoutSec', defaultCtx: 8192, defaultPort: 18081,
    label: '辅助多模态模型',
  },
  search: {
    modelKey: 'searchModel', mmprojKey: 'searchMmproj', ctxKey: 'searchCtx', portKey: 'searchPort',
    timeoutKey: 'searchTimeoutSec', loadKey: 'searchLoadTimeoutSec', defaultCtx: 8192, defaultPort: 18082,
    label: '联网搜索辅助模型',
  },
  vision: {
    modelKey: 'visionModel', mmprojKey: 'visionMmproj', ctxKey: 'visionCtx', portKey: 'visionPort',
    timeoutKey: 'visionTimeoutSec', loadKey: 'visionLoadTimeoutSec', maxKey: 'visionMaxTokens', defaultCtx: 0, defaultPort: 18083,
    label: '视觉读取模型',
  },
  asr: {
    modelKey: 'asrModel', mmprojKey: 'asrMmproj', ctxKey: 'asrCtx', portKey: 'asrPort',
    timeoutKey: 'asrTimeoutSec', loadKey: 'asrLoadTimeoutSec', maxKey: 'asrMaxTokens', defaultCtx: 0, defaultPort: 18084,
    label: '语音转写模型',
  },
  translate: {
    modelKey: 'translateModel', mmprojKey: 'translateMmproj', ctxKey: 'translateCtx', portKey: 'translatePort',
    timeoutKey: 'translateTimeoutSec', loadKey: 'translateLoadTimeoutSec', maxKey: 'translateMaxTokens', defaultCtx: 0, defaultPort: 18085,
    label: '翻译模型',
  },
  coder: {
    modelKey: 'coderModel', mmprojKey: 'coderMmproj', ctxKey: 'coderCtx', portKey: 'coderPort',
    timeoutKey: 'coderTimeoutSec', loadKey: 'coderLoadTimeoutSec', maxKey: 'coderMaxTokens', defaultCtx: 0, defaultPort: 18087,
    label: '代码子模型',
  },
  music: {
    modelKey: 'musicModel', mmprojKey: 'musicMmproj', ctxKey: 'musicCtx', portKey: 'musicPort',
    timeoutKey: 'musicTimeoutSec', loadKey: 'musicLoadTimeoutSec', maxKey: 'musicMaxTokens', defaultCtx: 0, defaultPort: 18086,
    label: '音乐理解模型',
  },
};

function dataUrl(mime, base64) {
  return 'data:' + (mime || 'application/octet-stream') + ';base64,' + String(base64 || '');
}

function normalizeImage(data) {
  const s = String(data || '');
  if (!s) throw new Error('图片数据为空');
  return /^data:/.test(s) ? s : dataUrl('image/png', s);
}

function stripPrefix(data) {
  return String(data || '').replace(/^data:[^,]*,/, '');
}

function postJson(url, body, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const payload = JSON.stringify(body);
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      timeout: Math.max(1000, Number(timeoutMs) || 180000),
    }, res => {
      let s = '';
      res.on('data', d => s += d);
      res.on('end', () => {
        try {
          const j = JSON.parse(s);
          if (res.statusCode >= 400) return reject(new Error((j && (j.error && j.error.message || j.error)) || ('HTTP ' + res.statusCode)));
          resolve(j);
        } catch (e) { reject(new Error('辅助模型返回不是 JSON：' + s.slice(0, 300))); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('辅助模型请求超时')));
    req.write(payload);
    req.end();
  });
}

function configKey(s, role) {
  const spec = ROLE_SPEC[role];
  return [s[spec.modelKey], s[spec.mmprojKey], s[spec.ctxKey], s.gpuLayers, s.threads, s.batch, s[spec.loadKey]].join('|');
}

function resolveCtx(settings, spec, model) {
  const raw = Number(settings && settings[spec.ctxKey]);
  if (Number.isFinite(raw) && raw > 0) return Math.max(2048, raw);
  // 0 = 自动：按模型原生上下文与当前空闲内存推导，不写死 8K/16K。
  if (model) {
    try {
      const p = modelProfile(model);
      if (p && p.recommendedCtx > 0) return p.recommendedCtx;
    } catch (_) {}
  }
  return spec.defaultCtx || 8192;
}

// 没有专属角色槽的辅助任务（如搜索规划）统一看全局上限：0 或负数都是不限。
function auxCap(settings, fallback) {
  const g = Number(settings && settings.auxMaxTokens);
  if (Number.isFinite(g)) return g > 0 ? g : -1;
  return fallback;
}

function roleMaxTokens(settings, role, fallback) {
  const spec = ROLE_SPEC[role];
  const v = spec && spec.maxKey ? Number(settings && settings[spec.maxKey]) : 0;
  if (Number.isFinite(v)) {
    if (v < 0) return -1;      // 用户显式选择“不限”，交给模型自己停在 EOS
    if (v > 0) return v;
  }
  // 角色槽没填就看全局：0 或负数是“不限”，正数按用户给的预算走。
  // 这样换到性能不受限的机器上，不会因为内置兜底把辅助任务扼短。
  const g = Number(settings && settings.auxMaxTokens);
  if (Number.isFinite(g)) {
    if (g < 0) return -1;
    if (g > 0) return g;
    return -1;
  }
  return fallback;
}

async function stop(role) {
  const roles = role ? [role] : Object.keys(slots);
  for (const r of roles) {
    const slot = slots[r];
    if (!slot) continue;
    if (slot.starting) { try { await slot.starting; } catch (_) {} }
    if (slot.service) { try { await slot.service.stop(); } catch (_) {} }
    slot.service = null;
    slot.key = '';
    slot.starting = null;
  }
}

async function ensure(settings, role) {
  const s = settings || {};
  const r = role || 'media';
  const spec = ROLE_SPEC[r];
  if (!spec) throw new Error('未知专用模型角色：' + r);
  const model = String(s[spec.modelKey] || '').trim();
  if (!model) throw new Error('还没有设置' + spec.label + '；请在「设置 → 专用模型」里选择模型和 mmproj，或留空复用辅助多模态模型');
  if (!fs.existsSync(model)) throw new Error(spec.label + '文件不存在：' + model);
  const key = configKey(s, r);
  const slot = slots[r];
  if (slot.service && slot.key === key && slot.service.proc) return slot.service;
  if (slot.starting && slot.key === key) return slot.starting;
  if (slot.service) { try { await slot.service.stop(); } catch (_) {} slot.service = null; }
  slot.key = key;
  slot.starting = (async () => {
    const svc = new LlamaService('aux-' + r);
    await svc.start({
      model,
      mmproj: String(s[spec.mmprojKey] || '').trim() || undefined,
      ctx: resolveCtx(s, spec, model),
      gpuLayers: Number(s.gpuLayers),
      threads: Number(s.threads) || 0,
      batch: Number(s.batch) || 0,
      port: Number(s[spec.portKey]) || spec.defaultPort,
      kind: 'chat',
      thinkingMode: 'off',
      thinkingBudgetPreset: 'off',
      reasoningBudget: 0,
      loadTimeoutSec: Number(s[spec.loadKey]) || 300,
      stopTimeoutSec: Number(s.modelStopTimeoutSec) || 5,
    });
    slot.service = svc;
    return svc;
  })();
  try { return await slot.starting; } finally { slot.starting = null; }
}

async function chat(role, parts, settings, opts) {
  const svc = await ensure(settings, role);
  const spec = ROLE_SPEC[role] || ROLE_SPEC.media;
  const timeoutMs = Math.max(5000, (Number(settings && settings[spec.timeoutKey]) || 180) * 1000);
  const messages = [];
  if (opts && opts.system) messages.push({ role: 'system', content: String(opts.system) });
  // 纯文本角色（coder/translate）不发送 content 数组，避免纯文本模型不接受多模态结构。
  const textOnly = Array.isArray(parts) && parts.length && parts.every(p => p && p.type === 'text');
  messages.push({ role: 'user', content: textOnly ? parts.map(p => String(p.text || '')).join('\n') : parts });
  const body = {
    model: 'local',
    messages,
    temperature: (opts && Number.isFinite(Number(opts.temperature))) ? Number(opts.temperature) : 0,
    max_tokens: (Number(opts && opts.maxTokens) < 0) ? -1 : Math.max(32, Number(opts && opts.maxTokens) || 512),
  };
  // 多模态在 CPU 上用贪心解码容易陷入重复 token；按调用方给的值加轻微重复惩罚。
  if (opts && Number(opts.repeatPenalty) > 0) body.repeat_penalty = Number(opts.repeatPenalty);
  const j = await postJson(svc.base + '/v1/chat/completions', body, timeoutMs);
  const msg = j && j.choices && j.choices[0] && j.choices[0].message;
  return String((msg && (msg.content || msg.reasoning_content)) || '').trim();
}

async function describeImage(data, settings, prompt, role) {
  const image = normalizeImage(data);
  const text = String(prompt || '请用中文详细描述这张图片：先逐字提取所有可见文字（保留原顺序），再说明界面/物体、布局和关键细节。不要编造看不清的内容。');
  const r = role || (String((settings || {}).visionModel || '').trim() ? 'vision' : 'media');
  return chat(r, [
    { type: 'text', text },
    { type: 'image_url', image_url: { url: image } },
  ], settings, { maxTokens: roleMaxTokens(settings, r, 700), temperature: 0.2, repeatPenalty: 1.08 });
}

async function transcribeAudio(data, settings, mime, role) {
  const format = String(mime || 'audio/wav').split('/')[1] || 'wav';
  const r = role || (String((settings || {}).asrModel || '').trim() ? 'asr' : 'media');
  const prompt = r === 'asr'
    ? '请原样转写这段语音，只输出转写文字；听不清的地方写[听不清]，不要编造。'
    : '请原样转写这段语音，只输出转写文字；听不清的地方写[听不清]，不要编造。如果这是音乐，则改为描述歌词、曲风、情绪和乐器。';
  return chat(r, [
    { type: 'text', text: prompt },
    { type: 'input_audio', input_audio: { data: stripPrefix(data), format } },
  ], settings, { maxTokens: roleMaxTokens(settings, r, 900), temperature: 0.1, repeatPenalty: 1.05 });
}

// 音乐理解：优先用专用 music 模型，留空则复用 media 多模态模型；只描述可听到的内容，不编造。
async function analyzeMusic(data, settings, mime, prompt, role) {
  const r = role || (String((settings || {}).musicModel || '').trim() ? 'music' : 'media');
  const format = String(mime || 'audio/wav').split('/')[1] || 'wav';
  const text = String(prompt || '请分析这段音乐：曲风/类型、情绪、节奏快慢、主要乐器、是否有人声、能听清的歌词；听不清就写[听不清]，不要编造。');
  return chat(r, [
    { type: 'text', text },
    { type: 'input_audio', input_audio: { data: stripPrefix(data), format } },
  ], settings, { maxTokens: roleMaxTokens(settings, r, 700), temperature: 0.3, repeatPenalty: 1.05 });
}

// 翻译专用：留空由调用方回退主模型；这里只负责真正启动 translate 槽位。
async function translateText(text, target, settings) {
  const targetLang = String(target || '简体中文').trim() || '简体中文';
  const sys = '你是专业翻译。只输出译文，不要解释、不要加引号；保留代码、URL、数字、专有名词和 Markdown 结构；不确定的术语保留原文。';
  return chat('translate', [
    { type: 'text', text: '把下面的内容翻译成' + targetLang + '：\n\n' + String(text || '') },
  ], settings, { system: sys, maxTokens: roleMaxTokens(settings, 'translate', Math.max(256, Math.min(4096, String(text || '').length * 2))) });
}

function configured(role, settings) {
  const spec = ROLE_SPEC[role];
  return !!(spec && String((settings || {})[spec.modelKey] || '').trim());
}

// 搜索规划专用：Fathom-Search 是 Qwen3 的 DeepSearch 微调，必须显式 /no_think，
// 否则会把预算全花在 reasoning 里，正文为空。提示词与 deep_research 的 planner 契约一致。
async function planSearch(question, depth, settings) {
  const n = Math.max(2, Math.min(5, Number(depth) || 3));
  const sys = '/no_think 你是研究规划子智能体。只输出 JSON 对象，字段：goal、scope、non_goals（数组）、subquestions（' + n + ' 个对象，每项必须有 question、search_query、purpose、expected_evidence）。search_query 是 2-8 个短关键词，不要问句；purpose 写清支撑哪个判断；expected_evidence 写清需要什么一手证据。不要解释，不要 Markdown。';
  const user = '/no_think 总问题：' + String(question || '') + '\n请拆成 ' + n + ' 个左右、能分别查证事实的子问题，并给出中文短检索词和所需证据。';
  return chat('search', [{ type: 'text', text: user }], settings, { maxTokens: auxCap(settings, 520), system: sys });
}

// 专用模型自检：真实加载并做一次最小推理，返回实际端口和耗时；默认测完即卸载，避免占内存。
async function ping(settings, role, opts) {
  const r = role || 'media';
  const spec = ROLE_SPEC[r];
  if (!spec) return { role: r, ok: false, error: '未知角色' };
  if (!configured(r, settings)) return { role: r, label: spec.label, ok: true, skipped: true, reason: '未配置，按自动路由复用其它模型' };
  const at = Date.now();
  try {
    const svc = await ensure(settings, r);
    const reply = await chat(r, [{ type: 'text', text: '只回复 OK' }], settings, { maxTokens: 32 });
    const out = { role: r, label: spec.label, ok: true, port: svc.port, ms: Date.now() - at, reply: String(reply || '').slice(0, 120) };
    if (!(opts && opts.keep)) await stop(r);
    return out;
  } catch (e) {
    const out = { role: r, label: spec.label, ok: false, ms: Date.now() - at, error: (e && e.message) || String(e) };
    if (!(opts && opts.keep)) { try { await stop(r); } catch (_) {} }
    return out;
  }
}

function status() {
  const out = {};
  for (const r of Object.keys(slots)) {
    const s = slots[r].service;
    out[r] = s ? { ok: true, port: s.port, model: s.model, base: s.base } : { ok: false, port: 0, model: '', base: '' };
  }
  return out;
}

module.exports = { ensure, stop, chat, ping, describeImage, transcribeAudio, analyzeMusic, translateText, planSearch, status, configured, normalizeImage, dataUrl, roleMaxTokens, ROLE_SPEC };
