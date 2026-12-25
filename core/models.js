'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const { EventEmitter } = require('events');

const resources = require('./resources');
const winproc = require('./winproc');
const thinking = require('./thinking');
const RUNTIME_DIR = path.join(__dirname, '..', 'runtime', 'llama');
const SERVER_EXE = path.join(RUNTIME_DIR, 'llama-server.exe');
const NO_THINK_TEMPLATE = path.join(RUNTIME_DIR, '..', 'prompts', 'qwen-no-think.jinja');

// 逻辑线程数不等于物理核。CPU 推理超过物理核太多会因超线程争用变慢；
// 在 6 核 12 线程的 i5 上实测 8 线程明显快于 12 线程，也快于 llama.cpp 默认的 6。
function physicalCores() {
  try {
    const out = execFileSync('wmic', ['cpu', 'get', 'NumberOfCores', '/value'], {
      windowsHide: true, encoding: 'utf8', timeout: 2000,
    });
    let sum = 0;
    for (const m of out.matchAll(/NumberOfCores=(\d+)/g)) sum += Number(m[1]);
    if (sum > 0) return sum;
  } catch (_) {}
  return Math.max(1, Math.round(os.cpus().length * 0.67));
}

function autoThreads() {
  const logical = Math.max(1, os.cpus().length);
  const physical = physicalCores();
  return Math.max(1, Math.min(logical, physical + 2));
}

function resolveThreads(value) {
  const n = Number(value);
  if (Number.isFinite(n) && n < 0) return Math.max(1, os.cpus().length);
  if (Number.isFinite(n) && n > 0) return Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(n)));
  return autoThreads();
}

// 运行时后端探测：不是所有 llama-server 都带 CUDA/Vulkan。设置里的 -1=全部
// 在纯 CPU 构建上会被 llama.cpp 忽略，必须先问运行时真实有哪些设备，不能假装有 GPU。
let deviceCache;
let deviceCacheKey = '';
// 缓存必须跟“当前实际运行时”绑定。切换 CPU/Vulkan/CUDA 包后如果沿用旧缓存，
// 会把可用 GPU 误判成纯 CPU，出现 ngl=0 的静默降级。
function backendKey(exe) {
  try {
    const st = fs.statSync(exe);
    return exe.toLowerCase() + '|' + st.size + '|' + Math.round(st.mtimeMs);
  } catch (_) { return exe.toLowerCase(); }
}
function backendInfo(force) {
  let exe = '';
  try { exe = resources.llamaServer() || SERVER_EXE; } catch (_) { exe = SERVER_EXE; }
  const key = backendKey(exe);
  if (!force && deviceCache !== undefined && deviceCacheKey === key) return deviceCache;
  try {
    const out = execFileSync(exe, ['--list-devices'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
    const raw = String(out || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const devices = raw.filter(s => !/^available devices/i.test(s) && !/^\(?none\)?$/i.test(s) && !/:$/.test(s));
    deviceCache = { available: devices.length > 0, devices, raw, exe };
  } catch (_) {
    deviceCache = { available: false, devices: [], raw: [], exe };
  }
  deviceCacheKey = key;
  return deviceCache;
}
function resetBackendCache() { deviceCache = undefined; deviceCacheKey = ''; }

// -1 表示“按当前显存自动选择能装下的层数”，不再盲目写 999。
// 显存要同时容纳“每层权重 + 该层 KV”，并预留驱动/图/上下文临时缓冲。
function gpuDeviceMemory() {
  const b = backendInfo();
  if (!b || !b.available) return null;
  for (const line of (b.devices || [])) {
    const m = String(line).match(/(\d+)\s*MiB\s*,\s*(\d+)\s*MiB\s+free/i);
    if (m) return { totalMB: Number(m[1]), freeMB: Number(m[2]), line: String(line) };
  }
  return null;
}

function autoGpuLayers(model, ctx, mmproj) {
  const dev = gpuDeviceMemory();
  if (!dev || !model || !fs.existsSync(model)) return 0;
  let prof;
  try { prof = modelProfile(model); } catch (_) { return 0; }
  const layers = Number(prof.layers);
  const sizeBytes = Number(fs.statSync(model).size) || 0;
  if (!layers || !sizeBytes) return 0;
  const ctxN = Math.max(2048, Number(ctx) || Number(prof.nativeCtx) || 16384);
  const weightsPerLayerMB = (sizeBytes / (layers + 1)) / (1024 * 1024);
  const kvPerLayerMB = ((Number(prof.kvPerToken) || 0) * ctxN / layers) / (1024 * 1024);
  const reserveMB = Math.max(256, dev.totalMB * 0.10);
  let budget = dev.freeMB - reserveMB;
  if (mmproj && fs.existsSync(mmproj)) {
    // mmproj 通常整体放在 GPU；只按一半估算，剩余交给运行时自适应。
    budget -= (Number(fs.statSync(mmproj).size) || 0) / (1024 * 1024) * 0.5;
  }
  const perLayer = weightsPerLayerMB + kvPerLayerMB;
  const n = perLayer > 0 ? Math.floor(budget / perLayer) : 0;
  return Math.max(0, Math.min(layers + 1, n));
}

// 兼容旧调用：显式 >=0 为手填；-1 时用当前模型、上下文和显存算。
function effectiveGpuLayers(value, opts) {
  const n = Number(value);
  if (Number.isFinite(n) && n >= 0) return Math.floor(n);
  if (!backendInfo().available) return 0;
  const o = opts || {};
  if (o.model) return autoGpuLayers(o.model, o.ctx, o.mmproj);
  return -1;
}

// 上下文统一口径：用户值 > 0 原样使用；0/空表示按模型体量和当前内存自动推荐。
let ctxCache = new Map();
function effectiveCtx(settings, fallback) {
  const s = settings || {};
  const user = Number(s.ctx);
  if (Number.isFinite(user) && user > 0) return Math.max(512, Math.floor(user));
  const model = String(s.chatModel || '');
  const key = model + '|' + (Number(s.memGB) || 0) + '|' + (Number(s.freeGB) || 0);
  if (ctxCache.has(key)) return ctxCache.get(key);
  let ctx = 0;
  try { if (model && fs.existsSync(model)) ctx = modelProfile(model).recommendedCtx; } catch (_) {}
  if (!(ctx > 0)) ctx = Math.max(512, Number(fallback) || 16384);
  if (ctxCache.size > 20) ctxCache.clear();
  ctxCache.set(key, ctx);
  return ctx;
}

// ---------------------------------------------------------------- GGUF 元数据

function readHead(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

const metaCache = new Map();

// 有些 GGUF 不写 general.parameter_count；按文件大小和量化位宽估算参数量，
// 只用于思考预算/内存建议，不是硬编码某个模型。未知量化按 8 bit 估算。
function estimateParams(file, fileType, sizeHint) {
  const bits = {
    0: 32, 1: 16, 2: 4.5, 3: 5, 7: 8.5, 8: 5.5, 9: 6, 10: 2.6, 11: 3.4,
    12: 3.9, 13: 4.3, 14: 4.5, 15: 4.8, 16: 5.5, 17: 5.7, 18: 6.6,
  }[Number(fileType)];
  let b = bits;
  if (!b) {
    const n = String(file || '').toLowerCase();
    if (/q8_0/.test(n)) b = 8.5;
    else if (/q6_k/.test(n)) b = 6.6;
    else if (/q5_k_m/.test(n)) b = 5.7;
    else if (/q5_k_s/.test(n)) b = 5.5;
    else if (/q4_k_m/.test(n)) b = 4.8;
    else if (/q4_k_s|q4_0/.test(n)) b = 4.5;
    else if (/q3_k_l/.test(n)) b = 4.3;
    else if (/q3_k_m/.test(n)) b = 3.9;
    else if (/q3_k_s/.test(n)) b = 3.4;
    else if (/q2_k/.test(n)) b = 2.6;
    else if (/f16|bf16/.test(n)) b = 16;
    else if (/f32/.test(n)) b = 32;
    else b = 8;
  }
  let size = Number(sizeHint) || 0;
  if (!size) { try { size = fs.statSync(file).size; } catch (_) {} }
  if (!size) return 0;
  return Math.round((size * 8 / b) / 1e8) * 1e8;
}

function ggufMeta(file) {
  let cacheKey = '';
  try {
    const st = fs.statSync(file);
    cacheKey = file + '|' + st.size + '|' + st.mtimeMs;
    const hit = metaCache.get(cacheKey);
    if (hit) return Object.assign({}, hit);
  } catch (_) {}
  const out = {
    name: path.basename(file), arch: '', context: 0, nativeCtx: 0, layers: 0,
    heads: 0, kvHeads: 0, keyLen: 0, valueLen: 0, headDim: 0, experts: 0,
    params: 0, fileType: 0, quant: '', error: '',
  };
  try {
    // 词表和 tokenizer 元数据可能超过 8MB（Qwen 系词表尤其大），读 64MB 才能拿到 block_count 等关键字段
    const b = readHead(file, 64 * 1024 * 1024);
    let p = 0;
    const u32 = () => { const v = b.readUInt32LE(p); p += 4; return v; };
    const u64 = () => { const v = Number(b.readBigUInt64LE(p)); p += 8; return v; };
    const i32 = () => { const v = b.readInt32LE(p); p += 4; return v; };
    const f32 = () => { const v = b.readFloatLE(p); p += 4; return v; };
    const str = () => { const n = u64(); if (p + n > b.length) throw new Error('eof'); const s = b.subarray(p, p + n).toString('utf8'); p += n; return s; };
    if (b.subarray(0, 4).toString('ascii') !== 'GGUF') return out;
    p = 4;
    const version = u32();
    const tensorCount = u64();
    const kvCount = Number(b.readBigUInt64LE(p)); p += 8;
    const kv = {};
    let chatTemplate = '';
    const sizes = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
    for (let i = 0; i < kvCount; i++) {
      const key = str();
      const type = u32();
      let val = null;
      if (type === 8) val = str();
      else if (type === 9) {
        const et = u32();
        const n = u64();
        if (et === 8) {
          // 词表可能很大；只保留前 8 个，其余跳过
          const keep = Math.min(n, 8);
          for (let j = 0; j < keep; j++) str();
          for (let j = keep; j < n; j++) str();
          val = '[array]';
        } else {
          const sz = sizes[et] || 1;
          p += n * sz;
          val = '[array]';
        }
      } else if (type === 0) { val = b.readUInt8(p); p += 1; }
      else if (type === 1) { val = b.readInt8(p); p += 1; }
      else if (type === 2) { val = b.readUInt16LE(p); p += 2; }
      else if (type === 3) { val = b.readInt16LE(p); p += 2; }
      else if (type === 4) val = u32();
      else if (type === 5) val = i32();
      else if (type === 6) val = f32();
      else if (type === 7) { val = b.readUInt8(p) !== 0; p += 1; }
      else if (type === 10) val = u64();
      else if (type === 11) { val = Number(b.readBigInt64LE(p)); p += 8; }
      else if (type === 12) { val = b.readDoubleLE(p); p += 8; }
      else break;
      if (p > b.length) break;
      kv[key] = val;
      if (key === 'general.name') out.name = String(val);
      if (key === 'general.architecture') out.arch = String(val);
      if (key === 'general.parameter_count') out.params = Number(val) || 0;
      if (key === 'general.file_type') out.fileType = Number(val) || 0;
      if (key === 'tokenizer.chat_template') chatTemplate = String(val || '');
    }
    const arch = out.arch;
    if (arch) {
      const num = (suffix) => Number(kv[arch + suffix]) || 0;
      out.nativeCtx = num('.context_length') || out.nativeCtx;
      out.context = out.nativeCtx;
      out.layers = num('.block_count') || out.layers;
      out.heads = num('.attention.head_count') || out.heads;
      out.kvHeads = num('.attention.head_count_kv') || out.kvHeads;
      out.keyLen = num('.attention.key_length') || out.keyLen;
      out.valueLen = num('.attention.value_length') || out.valueLen;
      out.experts = num('.expert_count') || out.experts;
      out.headDim = out.keyLen || (out.heads ? Math.round((num('.embedding_length') || 0) / out.heads) : 0);
      if (!out.kvHeads) out.kvHeads = out.heads;
    }
    if (!out.nativeCtx && out.context) out.nativeCtx = out.context;
    out.thinking = thinking.classify({ file, name: out.name, arch: out.arch, template: chatTemplate });
    const ft = out.fileType;
    const quants = { 0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1', 10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M', 16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K', 19: 'Q8_K' };
    out.quant = quants[ft] || '';
    if (!out.quant) {
      const m = path.basename(file).match(/\.(I?Q[0-9][A-Z0-9_]*|F16|F32|BF16)/i);
      if (m) out.quant = m[1].toUpperCase();
    }
    if (!out.params) out.params = estimateParams(file, ft);
  } catch (err) {
    out.error = err.message;
  }
  if (cacheKey) {
    if (metaCache.size > 60) metaCache.clear();
    metaCache.set(cacheKey, Object.assign({}, out));
  }
  return out;
}

// 依据 GGUF 头信息和本机可用内存给出适配评估，不设人为上限
function modelProfile(file, hw) {
  const meta = ggufMeta(file);
  const mem = hw || hardware();
  let size = 0;
  try { size = fs.statSync(file).size; } catch (_) {}
  const layers = Math.max(0, meta.layers || 0);
  const kvHeads = Math.max(0, meta.kvHeads || meta.heads || 0);
  const keyLen = Math.max(0, meta.keyLen || meta.headDim || 0);
  const valueLen = Math.max(0, meta.valueLen || meta.headDim || 0);
  // llama.cpp 默认 KV cache 为 F16：每 token 每层 K/V 各一份
  const kvPerToken = layers && kvHeads && (keyLen + valueLen) ? layers * kvHeads * (keyLen + valueLen) * 2 : 0;
  const weightsGB = size / 1024 ** 3;
  const freeGB = Number(mem.freeGB) || 0;
  const totalGB = Number(mem.memGB) || 0;
  const usableGB = Math.max(0, Math.min(freeGB * 0.82, totalGB * 0.7) - weightsGB * 1.08);
  const byMem = kvPerToken > 0 ? Math.floor((usableGB * 1024 ** 3) / kvPerToken) : 0;
  const nativeCtx = Math.max(0, meta.nativeCtx || 0);
  // 不再把建议上下文硬压在 16K：模型原生支持多少、内存够多少，就建议到多少。
  let recommendedCtx = nativeCtx > 0 ? nativeCtx : 16384;
  if (byMem > 0) recommendedCtx = Math.min(recommendedCtx, Math.max(2048, Math.floor(byMem / 1024) * 1024));
  // usableGB<=0 表示权重已经吃满可用内存，不能再把原生上限当成建议值。
  if (byMem <= 0 || usableGB <= 0) recommendedCtx = 2048;
  if (recommendedCtx < 2048) recommendedCtx = 2048;
  const canLoad = weightsGB * 1.08 < Math.max(freeGB * 0.92, totalGB * 0.55);
  let stars = 1;
  if (canLoad && recommendedCtx >= 4096) stars = 3;
  if (canLoad && recommendedCtx >= 8192) stars = 4;
  if (canLoad && recommendedCtx >= 16384 && weightsGB < Math.max(freeGB * 0.55, totalGB * 0.4)) stars = 5;
  const threads = autoThreads();
  const warnings = [];
  if (!meta.layers) warnings.push('没有读到 block_count，上下文建议会偏保守');
  if (!meta.kvHeads) warnings.push('没有读到 KV 头数，KV 内存估算不可用');
  if (usableGB <= 0) warnings.push('当前空闲内存不足以给该模型留出 KV 缓存，建议换更小模型或关闭其他程序');
  if (meta.arch && /spark|mimo|qwen3/i.test(meta.arch) && !meta.layers) warnings.push('新架构元数据键名与旧解析器不同，请以实际加载结果为准');
  if (weightsGB > freeGB * 0.9) warnings.push('模型体积接近当前空闲内存，建议先关闭其他程序');
  return {
    file, name: meta.name, arch: meta.arch, quant: meta.quant, size, sizeGB: Math.round(weightsGB * 100) / 100,
    nativeCtx, layers, heads: meta.heads, kvHeads: meta.kvHeads, keyLen: meta.keyLen, valueLen: meta.valueLen,
    experts: meta.experts, kvPerToken, byMem, recommendedCtx, threads, stars, canLoad,
    freeGB, totalGB, warnings, metaError: meta.error || '',
    thinking: meta.thinking,
    thinkingRecommendation: thinking.recommend(meta.thinking, {
      params: meta.params, ctx: recommendedCtx, backend: backendInfo(),
    }),
  };
}

function scanModels(dirs, opts) {
  const o = opts || {};
  const maxDepth = Math.max(1, Number(o.depth) || 12);
  const maxFiles = Math.max(1, Number(o.limit) || 2000);
  const seenFile = new Set();
  const seenDir = new Set();
  const out = [];
  const skip = new Set(['node_modules', '.git', 'dist', 'build', 'out', '__pycache__', '.cache']);
  const addFile = (file) => {
    const real = (() => { try { return fs.realpathSync(file); } catch (_) { return path.resolve(file); } })();
    if (seenFile.has(real) || !/\.gguf$/i.test(real)) return;
    seenFile.add(real);
    let st; try { st = fs.statSync(real); } catch (_) { return; }
    if (!st.isFile()) return;
    const meta = ggufMeta(real);
    const base = path.basename(real);
    out.push(Object.assign({}, meta, { path: real, name: base, file: base, size: st.size, mmproj: /mmproj|projector|vision-encoder/i.test(base) }));
  };
  const walk = (dir, depth) => {
    if (!dir || depth < 0 || out.length >= maxFiles) return;
    let real; try { real = fs.realpathSync(dir); } catch (_) { return; }
    if (seenDir.has(real)) return;
    seenDir.add(real);
    let st; try { st = fs.statSync(real); } catch (_) { return; }
    if (st.isFile()) { addFile(real); return; }
    if (!st.isDirectory()) return;
    let ents = [];
    try { ents = fs.readdirSync(real, { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents) {
      if (out.length >= maxFiles) return;
      if (e.name.startsWith('.') || skip.has(e.name)) continue;
      const p = path.join(real, e.name);
      let isDir = e.isDirectory();
      if (e.isSymbolicLink()) { try { isDir = fs.statSync(p).isDirectory(); } catch (_) { continue; } }
      if (isDir) walk(p, depth - 1);
      else addFile(p);
    }
  };
  for (const d of dirs || []) walk(String(d || '').trim(), maxDepth);
  out.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  return out;
}

// ---------------------------------------------------------------- 端口与健康检查

function freePort(start) {
  return new Promise((resolve) => {
    const tryPort = (p) => {
      const s = net.createServer();
      s.once('error', () => tryPort(p + 1));
      s.once('listening', () => {
        const actual = s.address() && s.address().port ? s.address().port : p;
        s.close(() => resolve(actual));
      });
      s.listen(p, '127.0.0.1');
    };
    try {
      const first = Number.isFinite(Number(start)) && Number(start) >= 0 ? Number(start) : 18080;
      tryPort(first);
    } catch (_) { tryPort(18080); }
  });
}

function httpJson(url, timeout) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeout || 2000 }, res => {
      let s = '';
      res.on('data', d => s += d);
      res.on('end', () => {
        try { resolve(JSON.parse(s)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

// 说明：加载失败时不去猜日志内容（进程刚退出时日志还没落盘，读到的是半截），
// 只把日志路径和退出码给出来，用户点开就能看到完整原因。

async function waitHealth(port, timeoutMs, onLog, aborted) {  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (aborted && aborted()) throw new Error('推理服务已退出，未完成加载；请查看模型日志');
    try {
      const j = await httpJson(`http://127.0.0.1:${port}/health`, 1500);
      if (j && (j.status === 'ok' || j.status === 'loading')) return j;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 800));
  }
  throw new Error('模型服务启动超时');
}

// ---------------------------------------------------------------- 服务管理

class LlamaService extends EventEmitter {
  constructor(kind) {
    super();
    this.kind = kind;
    this.proc = null;
    this.port = 0;
    this.model = '';
    this.startedAt = 0;
    this.lastLog = '';
    this.logFile = '';
    this.thinking = null;
    this.stopTimeoutMs = 5000;
  }

  get base() { return this.port ? `http://127.0.0.1:${this.port}` : ''; }

  async start(opts) {
    const { model, ctx, gpuLayers, threads, batch, mmproj, port, kind } = opts;
    const loadTimeoutMs = Math.max(1000, (Number(opts.loadTimeoutSec) || 600) * 1000);
    this.stopTimeoutMs = Math.max(500, (Number(opts.stopTimeoutSec) || 5) * 1000);
    if (!model || !fs.existsSync(model)) throw new Error('模型文件不存在：' + model);
    const runtimeDir = resources.llamaDir() || RUNTIME_DIR;
    const serverExe = resources.llamaServer() || SERVER_EXE;
    const template = resources.noThinkTemplate() || NO_THINK_TEMPLATE;
    if (!fs.existsSync(serverExe)) throw new Error('缺少内置推理运行时：' + serverExe + '（可在设置里填写 runtimeDir，或补齐随包 runtime/llama）');
    await this.stop();
    this.port = await freePort(Number(port) > 0 ? Number(port) : 0);
    const args = [
      '-m', model,
      '--host', '127.0.0.1',
      '--port', String(this.port),
      '--no-webui',
      '--jinja',
      '--alias', 'local',
      '--parallel', '1',
    ];
    if (ctx && Number(ctx) > 0) args.push('-c', String(Number(ctx)));
    const gl = effectiveGpuLayers(gpuLayers, { model, ctx, mmproj });
    if (gl >= 0) args.push('-ngl', String(gl));
    else args.push('-ngl', '999');
    const nThreads = resolveThreads(threads);
    if (nThreads > os.cpus().length) throw new Error('CPU 线程数超过逻辑核：' + nThreads + ' > ' + os.cpus().length);
    args.push('-t', String(nThreads));
    if (Number(batch) > 0) args.push('-b', String(Number(batch)), '-ub', String(Number(batch)));
    if (mmproj && fs.existsSync(mmproj)) args.push('--mmproj', mmproj);
    // 生成型服务按模型模板自动识别思考类型；嵌入/重排不发送思考参数。
    if (kind !== 'embed' && kind !== 'rerank') {
      const meta = ggufMeta(model);
      const profile = meta.thinking || thinking.classify({ file: model, name: path.basename(model), arch: meta.arch, template: '' });
      const serviceSettings = Object.assign({}, opts.settings || opts, { chatParams: meta.params });
      const th = thinking.resolve(serviceSettings, profile, {
        params: meta.params, ctx: Number(ctx) || meta.nativeCtx, backend: backendInfo(),
      });
      this.thinking = th;
      if (profile.kind !== 'none') {
        args.push('--reasoning', th.reasoningMode);
        args.push('--reasoning-format', th.format || 'deepseek');
        if (profile.supportsEffort && th.effort && th.effort !== 'default') {
          args.push('--reasoning-effort', th.effort);
        }
        args.push('--reasoning-budget', String(th.budget));
        if (th.budget >= 0) args.push('--reasoning-budget-message', '思考预算已用完，请立即结束思考并直接给出最终答案。');
        if (!th.preserve) args.push('--no-reasoning-preserve');
        if (th.useNoThinkTemplate && fs.existsSync(template)) {
          args.push('--chat-template-file', template);
        } else if (th.requestKwargs) {
          args.push('--chat-template-kwargs', JSON.stringify(th.requestKwargs));
        }
      }
    }
    if (kind === 'embed') {
      args.push('--embeddings', '--pooling', 'mean');
      args.push('-c', String(Math.max(512, Number(ctx) || 512)));
    }
    if (kind === 'rerank') {
      // llama.cpp 的重排走分类头，不是生成；必须显式开启 reranking 并用 rank pooling。
      args.push('--reranking', '--pooling', 'rank');
      args.push('-c', String(Math.max(512, Number(ctx) || 512)));
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    // MCP/Node 直跑时没有 Electron app，回退到系统 APPDATA，日志仍写到 AICoder/logs。
    let userData = process.env.APPDATA || path.join(os.homedir(), '.config');
    try {
      const el = require('electron');
      if (el && el.app && typeof el.app.getPath === 'function') userData = el.app.getPath('appData');
    } catch (_) {}
    const logDir = path.join(userData, 'AICoder', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    this.logFile = path.join(logDir, `${kind || 'chat'}-${stamp}.log`);
    const out = fs.openSync(this.logFile, 'a');
    this.model = model;
    this.startedAt = Date.now();
    this.emit('status', { state: 'starting', kind: this.kind, model, port: this.port, message: '正在加载模型…' });
    const procEnv = Object.assign({}, process.env, {
      PATH: runtimeDir + ';' + (process.env.PATH || ''),
    });
    const proc = spawn(serverExe, args, {
      cwd: runtimeDir,
      windowsHide: true,
      stdio: ['ignore', out, out],
      env: procEnv,
    });
    this.proc = proc;
    proc.on('error', (err) => {
      this.emit('status', { state: 'error', kind: this.kind, model, message: err.message, port: this.port });
    });
    proc.on('exit', (code) => {
      if (this.proc === proc) {
        this.proc = null;
        this.emit('status', { state: code === 0 ? 'stopped' : 'error', kind: this.kind, model, port: this.port, message: code === 0 ? '模型已卸载' : '推理服务退出：' + code });
      }
    });

    try {
      await waitHealth(this.port, loadTimeoutMs, (s) => this.lastLog = s, () => !this.proc || this.proc.exitCode !== null);
      let props = null;
      try { props = await httpJson(this.base + '/props', 3000); } catch (_) {}
      const nCtx = props && props.default_generation_settings ? props.default_generation_settings.n_ctx : 0;
      this.nCtx = nCtx;
      this.emit('status', { state: 'ready', kind: this.kind, model, port: this.port, nCtx, message: '模型已加载' });
      return { port: this.port, base: this.base, nCtx, props };
    } catch (err) {
      // 先记下退出码再卸载，否则进程句柄一清就丢了。
      const exitCode = this.proc && typeof this.proc.exitCode === 'number' ? this.proc.exitCode : null;
      this.emit('status', { state: 'error', kind: this.kind, model, port: this.port, message: err.message });
      await this.stop();
      const extra = [];
      if (exitCode !== null) extra.push('退出码 ' + exitCode);
      if (this.logFile) extra.push('模型日志：' + this.logFile);
      const e2 = new Error(String((err && err.message) || err) + (extra.length ? '\n' + extra.join('\n') : ''));
      throw e2;
    } finally {
      try { fs.closeSync(out); } catch (_) {}
    }
  }

  async stop() {
    const p = this.proc;
    this.proc = null;
    if (!p) return;
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      const timer = setTimeout(finish, this.stopTimeoutMs);
      p.once('exit', finish);
      try {
        winproc.killTree(p.pid);
      } catch (_) { try { p.kill('SIGKILL'); } catch (_) {} }
      if (p.exitCode !== null) finish();
    });
    this.emit('status', { state: 'stopped', kind: this.kind, model: this.model, port: this.port, message: '模型已卸载' });
  }

  info() {
    return {
      alive: !!this.proc,
      port: this.port,
      model: this.model,
      base: this.base,
      nCtx: this.nCtx || 0,
      uptime: this.startedAt ? Date.now() - this.startedAt : 0,
      logFile: this.logFile,
      thinking: this.thinking ? {
        family: this.thinking.profile.family,
        mode: this.thinking.mode,
        enabled: this.thinking.enabled,
        budget: this.thinking.budget,
        budgetPreset: this.thinking.budgetPreset,
        effort: this.thinking.effort,
        note: this.thinking.note,
      } : null,
    };
  }
}

// 性能探测：只提示，不拦
function hardware() {
  const cpus = os.cpus();
  const gpuMem = gpuDeviceMemory();
  return {
    platform: process.platform,
    arch: process.arch,
    cpu: cpus.length ? cpus[0].model : 'unknown',
    cores: cpus.length,
    memGB: Math.round(os.totalmem() / 1024 / 1024 / 1024 * 10) / 10,
    freeGB: Math.round(os.freemem() / 1024 / 1024 / 1024 * 10) / 10,
    runtime: !!resources.llamaServer(),
    gpu: backendInfo(),
    gpuMem: gpuMem ? {
      totalGB: Math.round(gpuMem.totalMB / 1024 * 10) / 10,
      freeGB: Math.round(gpuMem.freeMB / 1024 * 10) / 10,
      line: gpuMem.line,
    } : null,
  };
}

function thinkingFor(file) {
  if (!file) return thinking.classify({});
  try { return ggufMeta(file).thinking || thinking.classify({ file }); } catch (_) { return thinking.classify({ file }); }
}

module.exports = { RUNTIME_DIR, SERVER_EXE, ggufMeta, modelProfile, scanModels, LlamaService, hardware, freePort, httpJson, autoThreads, resolveThreads, backendInfo, resetBackendCache, effectiveGpuLayers, effectiveCtx, thinkingFor, thinking };
