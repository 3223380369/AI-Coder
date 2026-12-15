'use strict';

// 辅助模型服务：一个负责媒体理解（LFM3-Omni），一个负责联网研究规划（Fathom-Search）。
// 两者都不占主模型上下文，按设置留空即完全不起服务；填了才按需启动，端口互不冲突。
const fs = require('fs');
const http = require('http');
const { LlamaService } = require('./models');

const slots = {
  media: { service: null, key: '', starting: null },
  search: { service: null, key: '', starting: null },
};

const ROLE_SPEC = {
  media: {
    modelKey: 'auxModel', mmprojKey: 'auxMmproj', ctxKey: 'auxCtx', portKey: 'auxPort',
    timeoutKey: 'auxTimeoutSec', loadKey: 'auxLoadTimeoutSec', defaultCtx: 8192, defaultPort: 18081,
  },
  search: {
    modelKey: 'searchModel', mmprojKey: 'searchMmproj', ctxKey: 'searchCtx', portKey: 'searchPort',
    timeoutKey: 'searchTimeoutSec', loadKey: 'searchLoadTimeoutSec', defaultCtx: 8192, defaultPort: 18082,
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
  if (!spec) throw new Error('未知辅助模型角色：' + r);
  const model = String(s[spec.modelKey] || '').trim();
  if (!model) throw new Error((r === 'search' ? '还没有设置联网搜索辅助模型' : '还没有设置辅助多模态模型') + '；请在「模型与性能」里选择模型和 mmproj');
  if (!fs.existsSync(model)) throw new Error('辅助模型文件不存在：' + model);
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
      ctx: Math.max(2048, Number(s[spec.ctxKey]) || spec.defaultCtx),
      gpuLayers: Number(s.gpuLayers),
      threads: Number(s.threads) || 0,
      batch: Number(s.batch) || 0,
      port: Number(s[spec.portKey]) || spec.defaultPort,
      kind: 'chat',
      deepThinking: false,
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
  messages.push({ role: 'user', content: parts });
  const body = {
    model: 'local',
    messages,
    temperature: 0,
    max_tokens: Math.max(32, Number(opts && opts.maxTokens) || 512),
  };
  const j = await postJson(svc.base + '/v1/chat/completions', body, timeoutMs);
  const msg = j && j.choices && j.choices[0] && j.choices[0].message;
  return String((msg && (msg.content || msg.reasoning_content)) || '').trim();
}

async function describeImage(data, settings, prompt) {
  const image = normalizeImage(data);
  const text = String(prompt || '请用中文详细描述这张图片：先逐字提取所有可见文字（保留原顺序），再说明界面/物体、布局和关键细节。不要编造看不清的内容。');
  return chat('media', [
    { type: 'text', text },
    { type: 'image_url', image_url: { url: image } },
  ], settings, { maxTokens: 700 });
}

async function transcribeAudio(data, settings, mime) {
  const format = String(mime || 'audio/wav').split('/')[1] || 'wav';
  return chat('media', [
    { type: 'text', text: '请原样转写这段语音，只输出转写文字；听不清的地方写[听不清]，不要编造。' },
    { type: 'input_audio', input_audio: { data: stripPrefix(data), format } },
  ], settings, { maxTokens: 900 });
}

// 搜索规划专用：Fathom-Search 是 Qwen3 的 DeepSearch 微调，必须显式 /no_think，
// 否则会把预算全花在 reasoning 里，正文为空。提示词与 deep_research 的 planner 契约一致。
async function planSearch(question, depth, settings) {
  const n = Math.max(2, Math.min(5, Number(depth) || 3));
  const sys = '/no_think 你是研究规划子智能体。只输出 JSON 对象，字段：goal、scope、non_goals（数组）、subquestions（' + n + ' 个对象，每项必须有 question、search_query、purpose、expected_evidence）。search_query 是 2-8 个短关键词，不要问句；purpose 写清支撑哪个判断；expected_evidence 写清需要什么一手证据。不要解释，不要 Markdown。';
  const user = '/no_think 总问题：' + String(question || '') + '\n请拆成 ' + n + ' 个左右、能分别查证事实的子问题，并给出中文短检索词和所需证据。';
  return chat('search', [{ type: 'text', text: user }], settings, { maxTokens: 520, system: sys });
}

function status() {
  const out = {};
  for (const r of Object.keys(slots)) {
    const s = slots[r].service;
    out[r] = s ? { ok: true, port: s.port, model: s.model, base: s.base } : { ok: false, port: 0, model: '', base: '' };
  }
  return out;
}

module.exports = { ensure, stop, chat, describeImage, transcribeAudio, planSearch, status, normalizeImage, dataUrl };
