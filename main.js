'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, session, net, clipboard, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

const store = require('./core/store');
const reaper = require('./core/process-reaper');
const supervisor = require('./core/engine-supervisor');
const checkpoints = require('./core/checkpoints');
const models = require('./core/models');
const thinking = require('./core/thinking');
const auxModel = require('./core/auxmodel');
const mcp = require('./core/mcp');
const research = require('./core/research');
const deepResearch = require('./tools/deep_research');
const kb = require('./core/kb');
const intent = require('./core/intent');
const modelAdvisor = require('./core/model-advisor');
const modelPlan = require('./core/model-plan');
const modelCatalog = require('./core/model-catalog');
const modelCatalogRemote = require('./core/model-catalog-remote');
const modelDownload = require('./core/model-download');
const contextPlan = require('./core/context-plan');
const engineRegistry = require('./core/engine-registry');
const roleMatrix = require('./core/role-matrix');
const enginePacks = require('./core/engine-packs');
const diffusion = require('./core/diffusion');
const audioEngine = require('./core/audio-engine');
const musicService = require('./core/music-service');
const toolchains = require('./core/toolchains');
const resources = require('./core/resources');
const container = require('./core/container');
const containerProvision = require('./core/container-provision');
const renderFetch = require('./core/render-fetch');
const acceptance = require('./core/acceptance');
const paths = require('./core/paths');
const orchestrator = require('./core/orchestrator');
const registerSessionsIpc = require('./main/ipc/sessions');
const { registerChatIpc } = require('./main/ipc/chat');
const registerWorkspaceIpc = require('./main/ipc/workspace');
const registerKbIpc = require('./main/ipc/kb');
const registerMediaIpc = require('./main/ipc/media');
const registerDialogsIpc = require('./main/ipc/dialogs');
const registerSystemIpc = require('./main/ipc/system');
const registerPanelsIpc = require('./main/ipc/panels');
const registerCheckpointsIpc = require('./main/ipc/checkpoints');
const registerReceiptsIpc = require('./main/ipc/receipts');
const registerMcpGuardIpc = require('./main/ipc/mcp-guard');
const registerSkillsIpc = require('./main/ipc/skills');
const receipts = require('./core/tool-receipts');
const mcpGuard = require('./core/mcp-guard');

function mcpName(s) {
  const raw = String(s || '');
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  // 中文服务器名会被整段替换成下划线，留出一串下划线既难读又容易撞名；
  // 这种情况下用一段短指纹，保证不同服务器/工具还能区分开。
  if (!/[a-zA-Z0-9]/.test(cleaned)) {
    let h = 0;
    for (let i = 0; i < raw.length; i++) h = (h * 31 + raw.charCodeAt(i)) >>> 0;
    return 'x' + h.toString(36).slice(0, 5);
  }
  return cleaned.replace(/_{2,}/g, '_').slice(0, 32);
}

async function refreshMcpTools(settings) {
  const s = settings || store.getSettings();
  toolbox.clearExternal();
  if (!String(s.mcpServers || '').trim()) return [];
  let list = [];
  try { list = await mcp.list(s); } catch (e) { console.error('[mcp] 工具发现失败', e.message); return []; }
  const tools = [];
  for (const srv of list) {
    if (!srv.ok) continue;
    for (const t of srv.tools) {
      const name = ('mcp_' + mcpName(srv.server) + '_' + mcpName(t.name)).slice(0, 64);
      tools.push({
        name,
        description: '[MCP:' + srv.server + '] ' + String(t.description || t.name || '').slice(0, 400),
        parameters: t.inputSchema || { type: 'object', properties: {} },
        source: 'mcp:' + srv.server,
        run: async (args) => {
          const cur = store.getSettings();
          // 第三方工具不是自家工具：默认每次首次调用都要用户点头，并按项目记住。
          const gate = await mcpGuard.ensure({
            workspace: store.workspace(),
            server: srv.server,
            tool: t.name,
            args: args || {},
            description: t.description || '',
            transport: srv.transport || 'stdio',
          });
          if (!gate.ok) return { ok: false, output: '[MCP 调用被拦截] ' + gate.error };
          const r = await mcp.call(cur, srv.server, t.name, args || {});
          const content = r && Array.isArray(r.content) ? r.content : [];
          const text = content.map(c => c && c.type === 'text' ? String(c.text || '') : (c ? '[' + c.type + ']' : '')).filter(Boolean).join('\n');
          return { ok: !(r && r.isError), output: (r && r.isError ? '[MCP 工具返回错误]\n' : '') + (text || JSON.stringify(r || {}).slice(0, 20000)) };
        },
      });
    }
  }
  toolbox.registerExternal(tools);
  console.log('[mcp] 已注入 ' + tools.length + ' 个工具');
  return tools;
}

// 显存探测只用于给建议，不参与准入或限速；没有 NVIDIA 驱动时返回 null。
let gpuCache;
function detectGpu() {
  if (gpuCache !== undefined) return gpuCache;
  try {
    const out = execFileSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], {
      encoding: 'utf8', timeout: 1800, windowsHide: true,
    });
    const first = String(out || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean)[0] || '';
    const parts = first.split(',').map(x => x.trim());
    const vramMB = Number(parts[1]) || 0;
    gpuCache = parts[0] ? { name: parts[0], vramMB, vramGB: Math.round(vramMB / 1024) } : null;
  } catch (_) {
    gpuCache = null;
  }
  return gpuCache;
}
function plainMath(s) {
  return String(s || '')
    .replace(/\\frac/g, ' / ').replace(/\\text/g, '')
    .replace(/\\times/g, ' × ').replace(/\\div/g, ' ÷ ')
    .replace(/\\approx/g, ' ≈ ').replace(/\\cdot/g, ' · ')
    .replace(/\\left|\\right/g, '')
    // 只清常见 LaTeX 命令，不能把 Windows 路径里的 \Users、\AppData 当成命令删掉。
    .replace(/\\(frac|text|times|div|approx|cdot|left|right|sqrt|alpha|beta|gamma|delta|epsilon|sum|int|partial|infty|leq|geq|neq|pm|mp|quad|qquad|hline|begin|end)(?![a-zA-Z])/g, '')
    .replace(/[{}]/g, '').replace(/\$\$?/g, '').replace(/\\\[|\\\]/g, '');
}
function tzFor(text) {
  const t = String(text || '');
  const pairs = [
    [/纽约|new york/i, 'America/New_York', '纽约'],
    [/洛杉矶|los angeles/i, 'America/Los_Angeles', '洛杉矶'],
    [/伦敦|london/i, 'Europe/London', '伦敦'],
    [/巴黎|paris/i, 'Europe/Paris', '巴黎'],
    [/柏林|berlin/i, 'Europe/Berlin', '柏林'],
    [/东京|tokyo|日本/i, 'Asia/Tokyo', '东京'],
    [/首尔|seoul|韩国/i, 'Asia/Seoul', '首尔'],
    [/新加坡|singapore/i, 'Asia/Singapore', '新加坡'],
    [/悉尼|sydney|澳大利亚/i, 'Australia/Sydney', '悉尼'],
    [/香港|hong kong/i, 'Asia/Hong_Kong', '香港'],
    [/北京|上海|深圳|广州|中国时间|北京时间/i, 'Asia/Shanghai', '北京时间'],
  ];
  for (const [re, zone, label] of pairs) if (re.test(t)) return { zone, label };
  return { zone: 'Asia/Shanghai', label: 'Asia/Shanghai' };
}
function kbRefs(hits) {
  // 传进来的可能是还没 await 的检索结果或空值：引用列表坏了不该把整轮回答顶掉。
  if (!Array.isArray(hits)) return [];
  return hits.map((h, i) => ({
    n: 'K' + (i + 1),
    title: h.doc && h.doc.title || '未命名资料',
    source: h.doc && h.doc.source || '',
    docId: h.doc && h.doc.id || '',
    snippet: String(h.text || '').slice(0, 220),
  }));
}
const agent = require('./core/agent');
const runner = require('./core/runner');
const media = require('./core/media');
const toolbox = require('./core/toolbox');
const taskLedger = require('./core/task-ledger');
const projectMemory = require('./core/project-memory');

app.setName('AI码匠');
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  // 第二个实例直接退出，不能继续走到 createWindow / 调试端口监听，
  // 否则就会出现 listen EADDRINUSE 127.0.0.1:8790 的主进程异常弹窗。
  app.quit();
  process.exit(0);
}
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});

let win = null;
let chatSvc = null;
let embedSvc = null;
let rerankSvc = null;
const aborts = new Map();
const outsideWriteApproved = new Set();
let adblock = { rules: [], allow: [], count: 0, blocked: 0 };
let researchSession = null;
let localApiServer = null;

function dataDir() { return store.dirs().data; }

function dirSize(dir) {
  let total = 0;
  try {
    const walk = (p) => {
      for (const e of fs.readdirSync(p, { withFileTypes: true })) {
        const f = path.join(p, e.name);
        if (e.isDirectory()) walk(f);
        else { try { total += fs.statSync(f).size; } catch (_) {} }
        if (total > 500 * 1024 * 1024) return;
      }
    };
    walk(dir);
  } catch (_) {}
  return total;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 880,
    minWidth: 980,
    minHeight: 620,
    backgroundColor: '#101216',
    title: 'AI码匠',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; });
  if (process.env.SHOT_PATH) {
    win.webContents.on('did-finish-load', () => {
      setTimeout(async () => {
        try { const img = await win.capturePage(); fs.writeFileSync(process.env.SHOT_PATH, img.toPNG()); } catch (_) {}
      }, 2500);
    });
  }
}

// ---------------------------------------------------------------- 广告拦截

function compileAdblock() {
  const file = path.join(__dirname, 'assets', 'easylistchina.txt');
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) {}
  const allowDomains = new Set();
  const allowFragments = [];
  const domains = new Set();
  const regexRules = [];
  const fragments = [];
  let total = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('!') || line.startsWith('[')) continue;
    // 外观规则（## / #@# / #?#）不属于网络请求拦截；APK 也明确例外规则不完整
    if (line.includes('##') || line.includes('#@#') || line.includes('#?#')) continue;
    if (line.startsWith('@@')) {
      const body = line.slice(2);
      const dm = body.match(/^\|\|([a-z0-9.-]+)\^?$/i);
      if (dm) allowDomains.add(dm[1].toLowerCase());
      else allowFragments.push(body.replace(/[|^]/g, '').replace(/\*/g, ''));
      continue;
    }
    if (line.length > 260) continue;
    total++;
    const dm = line.match(/^\|\|([a-z0-9.-]+)\^?$/i);
    if (dm) { domains.add(dm[1].toLowerCase()); continue; }
    // 没有通配/锚点的普通片段，用包含匹配，避免编译几千个正则
    if (!/[|^$*]/.test(line) && line.length >= 4) { fragments.push(line); continue; }
    try { regexRules.push(ruleToRegex(line)); } catch (_) {}
  }
  adblock = { rules: regexRules, domains, fragments, allowDomains, allowFragments, count: total, blocked: 0 };
  return adblock;
}

function ruleToRegex(rule) {
  let s = rule.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  if (s.startsWith('||')) s = '^https?://([^/]+\\.)?' + s.slice(2);
  else if (s.startsWith('|http')) s = '^' + s.slice(1);
  else if (s.startsWith('|')) s = '^' + s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1) + '$';
  return new RegExp(s, 'i');
}

let adblockReady = false;
function ensureAdblock() {
  if (!adblockReady) { compileAdblock(); adblockReady = true; }
  return adblock;
}

function setupAdblock() {
  const ses = session.fromPartition('persist:browser');
  ses.webRequest.onBeforeRequest((details, cb) => {
    try {
      const u = details.url || '';
      if (details.resourceType === 'mainFrame') return cb({ cancel: false });
      ensureAdblock();
      let host = '';
      try { host = new URL(u).hostname.toLowerCase(); } catch (_) {}
      if (host && adblock.allowDomains.has(host)) return cb({ cancel: false });
      for (const a of adblock.allowFragments) {
        if (a && u.includes(a)) return cb({ cancel: false });
      }
      if (host) {
        let h = host;
        while (h) {
          if (adblock.domains.has(h)) { adblock.blocked++; return cb({ cancel: true }); }
          const idx = h.indexOf('.');
          if (idx < 0) break;
          h = h.slice(idx + 1);
        }
      }
      for (const f of adblock.fragments) {
        if (f && u.includes(f)) { adblock.blocked++; return cb({ cancel: true }); }
      }
      for (const re of adblock.rules) {
        if (re.test(u)) { adblock.blocked++; return cb({ cancel: true }); }
      }
    } catch (_) {}
    cb({ cancel: false });
  });
  ses.setPermissionRequestHandler((wc, permission, cb) => cb(false));
}

function setupResearchSession() {
  researchSession = session.fromPartition('persist:research');
  const s = store.getSettings();
  if (s.proxy) {
    researchSession.setProxy({ proxyRules: s.proxy }).catch(() => {});
  } else {
    researchSession.setProxy({ mode: 'system' }).catch(() => {});
  }
}

async function fetchText(url, timeout, headers) {
  let u;
  try { u = new URL(url); } catch (_) { throw new Error('无效 URL'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('只支持 http/https');
  if (research.isPrivateHost(u.hostname)) throw new Error('拒绝访问本机或内网地址');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout || 22000);
  try {
    const r = await researchSession.fetch(u.toString(), {
      headers: Object.assign({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
      }, headers || {}),
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (/application\/pdf/.test(ct)) return '[PDF 链接，未直接解析]';
    return await r.text();
  } finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------- 模型服务

function engineContext() {
  let runtimePath = '';
  try { runtimePath = resources.llamaServer() || models.SERVER_EXE || ''; } catch (_) {}
  return {
    runtimeReady: !!(runtimePath && fs.existsSync(runtimePath)),
    runtimePath,
    localBase: chatBase(),
    localInfo: chatSvc ? chatSvc.info() : null,
    hardware: models.hardware(),
    gpu: models.backendInfo(),
  };
}

function engineSnapshot() {
  const ctx = engineContext();
  const snap = engineRegistry.snapshot(Object.assign({}, ctx, { settings: store.getSettings() }));
  snap.hardware = ctx.hardware;
  return snap;
}

async function stopLocalServices() {
  if (chatSvc) await chatSvc.stop();
  if (embedSvc) await embedSvc.stop();
  if (rerankSvc) await rerankSvc.stop();
  await auxModel.stop();
}

async function probeEngine(id) {
  const s = store.getSettings();
  const ctx = engineContext();
  const engine = engineRegistry.get(String(id || engineRegistry.resolve(s, ctx).activeId));
  if (!engine) return { ok: false, error: '未知引擎：' + id };
  if (engine.id === 'llama-local') {
    return {
      ok: !!ctx.runtimeReady,
      id: engine.id,
      transport: 'local',
      runtimePath: ctx.runtimePath,
      runtimeExists: !!ctx.runtimeReady,
      loaded: !!(ctx.localInfo && ctx.localInfo.alive),
      port: Number(ctx.localInfo && ctx.localInfo.port) || 0,
      nCtx: Number(ctx.localInfo && ctx.localInfo.nCtx) || 0,
      gpu: ctx.gpu,
      error: ctx.runtimeReady ? '' : '没有找到 llama-server 运行时',
    };
  }
  const url = engineRegistry.modelsUrl(s.remoteBase);
  if (!url) return { ok: false, id: engine.id, transport: 'remote', error: '没有填写远程地址' };
  let parsed;
  try { parsed = new URL(url); } catch (_) { return { ok: false, id: engine.id, transport: 'remote', error: '远程地址无效' }; }
  if (!/^http(s?):$/.test(parsed.protocol)) return { ok: false, id: engine.id, transport: 'remote', error: '只支持 http/https' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(url, {
      headers: Object.assign({ Accept: 'application/json' }, engineRegistry.authHeaders(s.remoteKey)),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let body = null;
    try { body = JSON.parse(text); } catch (_) {}
    const models = body && Array.isArray(body.data) ? body.data.map(m => m && (m.id || m.name)).filter(Boolean) : [];
    return {
      ok: r.ok,
      id: engine.id,
      transport: 'remote',
      status: r.status,
      url,
      models,
      configuredModel: s.remoteModel || '',
      modelFound: !!s.remoteModel && models.includes(s.remoteModel),
      error: r.ok ? '' : 'HTTP ' + r.status + ' ' + text.slice(0, 300),
    };
  } catch (err) {
    return { ok: false, id: engine.id, transport: 'remote', url, error: err.name === 'AbortError' ? '探测超时（6 秒）' : err.message };
  } finally { clearTimeout(timer); }
}

async function startChat(patch, ctxOverride) {
  const s = Object.assign(store.getSettings(), patch || {});
  const selected = engineRegistry.resolve(s, engineContext());
  if (selected.transport === 'remote') {
    if (!selected.ready) throw new Error(selected.warnings[0] || '远程引擎没有配置完整');
    return {
      base: selected.base, remote: true, nCtx: 0, engine: selected,
      hardware: models.hardware(),
      context: { ctx: 0, actual: 0, remote: true },
    };
  }
  if (!s.chatModel) throw new Error('还没有选择模型，去「设置 → 模型」添加 GGUF 文件');
  let profile = null;
  try { profile = models.modelProfile(s.chatModel); } catch (_) {}
  const plan = profile ? contextPlan.planInitial(profile, s, { freeGB: models.hardware().freeGB }) : null;
  const ctx = Number(ctxOverride) > 0
    ? Math.max(2048, Math.floor(Number(ctxOverride)))
    : (plan ? plan.ctx : models.effectiveCtx(s, 16384));
  chatSvc = chatSvc || new models.LlamaService('chat');
  chatSvc.removeAllListeners('status');
  chatSvc.on('status', st => win && win.webContents.send('model:status', st));
  const r = await chatSvc.start({
    model: s.chatModel, ctx, gpuLayers: models.effectiveGpuLayers(s.gpuLayers, { model: s.chatModel, ctx, mmproj: s.mmproj }), threads: s.threads,
    batch: s.batch, mmproj: s.mmproj, port: s.port, kind: 'chat',
    loadTimeoutSec: s.modelLoadTimeoutSec, stopTimeoutSec: s.modelStopTimeoutSec,
    settings: s,
  });
  return Object.assign({}, r, {
    hardware: models.hardware(),
    engine: engineRegistry.resolve(s, engineContext()),
    context: plan ? Object.assign({}, plan, { ctx, actual: r.nCtx || 0 }) : { ctx, actual: r.nCtx || 0 },
  });
}

// 上下文超限时按真实模型窗口/内存逐级扩窗；失败就保持原窗口，让上层压缩历史。
async function growChatContext() {
  const s = store.getSettings();
  const selected = engineRegistry.resolve(s, engineContext());
  if (selected.transport === 'remote') return { ok: false, reason: 'remote_engine', note: '远程引擎的上下文由服务端配置，客户端不自动扩窗' };
  if (!s.chatModel) return { ok: false, reason: 'no_model' };
  let profile = null;
  try { profile = models.modelProfile(s.chatModel); } catch (_) {}
  if (!profile) return { ok: false, reason: 'no_profile' };
  const current = Number(chatSvc && chatSvc.info().nCtx) || models.effectiveCtx(s, 16384);
  const plan = contextPlan.planGrow(profile, current, {
    freeGB: models.hardware().freeGB,
    minCtx: Math.max(16384, Number(s.agentMinCtx) || 0),
  });
  if (!plan.ok) return plan;
  try {
    const r = await startChat({}, plan.to);
    return { ok: true, from: current, to: r.nCtx || plan.to, requested: plan.to, plan };
  } catch (e) {
    // 新窗口加载失败时必须把原窗口拉回来，不能让对话停在没有模型的状态。
    try { await startChat({}, current); } catch (_) {}
    return { ok: false, from: current, to: current, requested: plan.to, plan, error: e.message };
  }
}

async function startEmbed(patch) {
  const s = Object.assign(store.getSettings(), patch || {});
  if (!s.embeddingModel) throw new Error('还没有选择嵌入模型');
  embedSvc = embedSvc || new models.LlamaService('embed');
  embedSvc.removeAllListeners('status');
  embedSvc.on('status', st => win && win.webContents.send('model:status', st));
  return embedSvc.start({
    model: s.embeddingModel,
    ctx: Number(s.embedCtx) > 0 ? Number(s.embedCtx) : 1024,
    gpuLayers: models.effectiveGpuLayers(s.gpuLayers), threads: s.threads,
    batch: Number(s.embedBatch) > 0 ? Number(s.embedBatch) : 512,
    port: 0, kind: 'embed',
    loadTimeoutSec: s.modelLoadTimeoutSec, stopTimeoutSec: s.modelStopTimeoutSec,
  });
}

async function startRerank(patch) {
  const s = Object.assign(store.getSettings(), patch || {});
  if (!s.rerankModel) throw new Error('还没有选择重排模型');
  rerankSvc = rerankSvc || new models.LlamaService('rerank');
  rerankSvc.removeAllListeners('status');
  rerankSvc.on('status', st => win && win.webContents.send('model:status', st));
  const effective = Object.assign({}, s, { ctx: Number(s.rerankCtx) || 0, chatModel: s.rerankModel });
  return rerankSvc.start({
    model: s.rerankModel,
    ctx: models.effectiveCtx(effective, 8192),
    gpuLayers: models.effectiveGpuLayers(s.gpuLayers), threads: s.threads,
    batch: Number(s.batch) > 0 ? Number(s.batch) : undefined,
    port: Number(s.rerankPort) > 0 ? Number(s.rerankPort) : 0, kind: 'rerank',
    loadTimeoutSec: s.rerankLoadTimeoutSec || s.modelLoadTimeoutSec,
    stopTimeoutSec: s.modelStopTimeoutSec,
  });
}

function chatBase() {
  if (chatSvc && chatSvc.info().alive) return chatSvc.base;
  return '';
}

function embedBase() {
  if (embedSvc && embedSvc.info().alive) return embedSvc.base;
  return '';
}

function rerankBase() {
  if (rerankSvc && rerankSvc.info().alive) return rerankSvc.base;
  return '';
}

let ensureChatPromise = null;
async function ensureChat() {
  const s = store.getSettings();
  const selected = engineRegistry.resolve(s, engineContext());
  if (selected.transport === 'remote') {
    if (!selected.ready) throw new Error(selected.warnings[0] || '远程引擎没有配置完整');
    return selected.base;
  }
  if (chatBase()) return chatBase();
  if (!ensureChatPromise) {
    ensureChatPromise = (async () => {
      await startChat();
      return chatBase();
    })().finally(() => { ensureChatPromise = null; });
  }
  return ensureChatPromise;
}

let ensureRerankPromise = null;
async function ensureRerank() {
  if (rerankBase()) return rerankBase();
  const s = store.getSettings();
  if (!s.rerankModel || s.rerankAutoStart === false) return '';
  if (!ensureRerankPromise) {
    ensureRerankPromise = (async () => {
      await startRerank();
      return rerankBase();
    })().finally(() => { ensureRerankPromise = null; });
  }
  return ensureRerankPromise;
}

// ---------------------------------------------------------------- IPC

function registerIpc() {
  ipcMain.handle('app:info', () => {
    const d = store.dirs();
    return {
      version: app.getVersion(),
      data: d.data, workspace: store.workspace(), workspaceInfo: store.workspaceInfo(),
      hardware: models.hardware(), settings: store.getSettings(),
      adblock: { rules: adblock.count, blocked: adblock.blocked },
      runtime: (resources.findRuntimeDir(store.getSettings()) || {}).path || models.RUNTIME_DIR,
      runtimeInfo: resources.manifest(store.getSettings()),
    };
  });

  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:save', async (e, patch) => {
    const s = store.saveSettings(patch);
    resources.configure(s);
    models.resetBackendCache();
    setupResearchSession();
    const pack = await toolbox.ensureOptional(s);
    // 外部工具的发现是异步的（要连服务器），保存不能等它；连完再通知界面刷一次，
    // 否则界面会先显示“少了几个外部工具”，看起来像工具被删了。
    refreshMcpTools(s)
      .then(() => {
        const win = BrowserWindow.getAllWindows()[0];
        if (win && !win.isDestroyed()) win.webContents.send('tools:changed', { count: toolbox.all().length });
      })
      .catch(e => console.error('[mcp]', e.message));
    const tools = toolbox.all().map(t => ({ name: t.name, description: t.description, source: t.source }));
    return Object.assign({}, s, { toolPack: pack, tools });
  });

  ipcMain.handle('tools:list', () => toolbox.all().map(t => ({ name: t.name, description: t.description, source: t.source })));
  ipcMain.handle('ledger:list', (e, limit) => taskLedger.list(store.getSettings(), store.workspace(), limit));
  ipcMain.handle('memory:list', () => projectMemory.list(store.workspace(), store.getSettings()));
  ipcMain.handle('memory:clear', () => projectMemory.clear(store.workspace(), store.getSettings()));
  ipcMain.handle('memory:forget', (e, kind, text) => projectMemory.forget(store.workspace(), store.getSettings(), kind, text));
  ipcMain.handle('ledger:status', (e, id) => {
    const r = taskLedger.status(id || null, store.getSettings(), store.workspace());
    if (!r.ok) return r;
    return { ok: true, task_id: r.task_id, state: r.state, integrity: r.integrity };
  });
  ipcMain.handle('sandbox:doctor', async () => {
    try {
      return await toolbox.run('sandbox_doctor', {}, { workspace: store.workspace(), settings: store.getSettings() });
    } catch (e) {
      return { ok: false, output: '沙盒运行时检测失败：' + e.message };
    }
  });
  ipcMain.handle('container:doctor', async () => {
    try {
      const s = store.getSettings();
      const found = await container.detect(true);
      const p = await container.plan(s);
      return { ok: p.use, found, plan: p };
    } catch (e) {
      return { ok: false, error: '容器后端检测失败：' + e.message };
    }
  });
  ipcMain.handle('container:provisionStatus', async () => {
    try {
      return await containerProvision.status();
    } catch (e) {
      return { ok: false, error: '容器自备状态检查失败：' + e.message };
    }
  });
  ipcMain.handle('container:provision', async (e) => {
    try {
      const logs = [];
      const r = await containerProvision.provision({
        onProgress: (m) => {
          logs.push(m);
          try { e.sender.send('container:provisionLog', m); } catch (_) {}
        },
      });
      if (r.ok) {
        const s = store.getSettings();
        s.sandboxContainerImage = r.image;
        if (!s.sandboxContainerBackend || s.sandboxContainerBackend === 'off') s.sandboxContainerBackend = 'auto';
        store.saveSettings(s);
        container.detect(true).catch(() => {});
      }
      return Object.assign({ logs }, r);
    } catch (err) {
      return { ok: false, error: '容器自备失败：' + err.message };
    }
  });
  ipcMain.handle('renderFetch:status', async () => {
    try {
      return await renderFetch.status(store.getSettings());
    } catch (e) {
      return { ok: false, error: '兜底浏览器状态检查失败：' + e.message };
    }
  });
  ipcMain.handle('renderFetch:pull', async (e) => {
    try {
      const logs = [];
      const r = await renderFetch.ensureImage(store.getSettings(), (m) => {
        logs.push(m);
        try { e.sender.send('renderFetch:pullLog', m); } catch (_) {}
      });
      return Object.assign({ logs }, r);
    } catch (err) {
      return { ok: false, error: '拉取兜底浏览器镜像失败：' + err.message };
    }
  });
  ipcMain.handle('renderFetch:test', async (e, url) => {
    try {
      const s = store.getSettings();
      const target = String(url || '').trim() || 'https://example.com';
      const r = await renderFetch.fetchPage(target, { settings: s, force: true });
      return Object.assign({ url: target }, r);
    } catch (err) {
      return { ok: false, error: '试抓失败：' + err.message };
    }
  });
  ipcMain.handle('app:acceptance', async () => {
    try {
      const s = store.getSettings();
      const r = await acceptance.save({ workspace: store.workspace(), settings: s, outDir: store.workspace() });
      return { ok: true, passed: r.report.passed, total: r.report.total, file: r.file, markdown: r.markdown, checks: r.report.checks };
    } catch (e) {
      return { ok: false, error: '本机验收失败：' + e.message };
    }
  });
  ipcMain.handle('toolchain:doctor', async () => {
    try {
      const s = store.getSettings();
      return await toolchains.report(s, s.apkProjectDir || store.workspace());
    } catch (e) {
      return { ok: false, output: '构建工具链检测失败：' + e.message };
    }
  });
  ipcMain.handle('paths:doctor', async () => {
    try {
      const s = store.getSettings();
      return resources.report(s, { dataDir: store.dirs().data, workspace: store.workspace(), projectDir: s.apkProjectDir });
    } catch (e) {
      return { ok: false, output: '路径与资源检测失败：' + e.message };
    }
  });
  ipcMain.handle('tools:reload', async () => { toolbox.reload(); await refreshMcpTools(store.getSettings()); return toolbox.all().map(t => ({ name: t.name, description: t.description, source: t.source })); });
  ipcMain.handle('tools:ensurePack', async (e, force) => toolbox.ensureOptional(store.getSettings(), !!force));

  registerDialogsIpc({ ipcMain, dialog, getWin: () => win });
  registerMediaIpc({ ipcMain, media, toolbox, store, dialog, getWin: () => win, fs, path, getDataDir: dataDir });

  ipcMain.handle('file:readData', async (e, p) => {
    try {
      if (!p || !fs.existsSync(p)) throw new Error('文件不存在');
      const st = fs.statSync(p);
      const capMb = Number(store.getSettings().readCapMb);
      if (capMb > 0 && st.size > capMb * 1024 * 1024) throw new Error('文件超过 ' + capMb + 'MB');
      const ext = path.extname(p).toLowerCase();
      const mimes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.webm': 'audio/webm', '.ogg': 'audio/ogg' };
      const mime = mimes[ext] || 'application/octet-stream';
      return { ok: true, data: 'data:' + mime + ';base64,' + fs.readFileSync(p).toString('base64'), mime, size: st.size };
    } catch (err) { return { ok: false, error: err.message }; }
  });

  function modelDownloadDir() {
    const s = store.getSettings();
    const dirs = (s.modelDirs || []).filter(Boolean);
    return dirs[0] || path.join(app.getPath('userData'), 'models');
  }
  function knownModelDirs() {
    const home = process.env.USERPROFILE || '';
    const s = store.getSettings();
    const envDirs = String(process.env.AICODER_MODEL_DIRS || '').split(path.delimiter).map(x => x.trim()).filter(Boolean);
    const roots = (s.modelDirs || []).concat(envDirs).filter(Boolean);
    const childDirs = [];
    // 用户通常只配置一个模型根目录，实际文件按角色/仓库分在一层子目录里。
    // 动态读取真实子目录，不写死 asr/tts/music 等名字；目录不存在就跳过。
    for (const root of roots.concat([path.join(__dirname, 'models')])) {
      try {
        for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
          if (!ent.isDirectory() || /^\./.test(ent.name)) continue;
          childDirs.push(path.join(root, ent.name));
        }
      } catch (_) {}
    }
    const candidates = []
      .concat(roots)
      .concat(childDirs)
      .concat([
        path.join(home, 'Models'),
        path.join(home, '.cache', 'lm-studio', 'models'),
        path.join(home, 'AppData', 'Local', 'Programs', 'LM Studio', 'models'),
      ])
      .filter(Boolean);
    return Array.from(new Set(candidates.map(p => path.resolve(p)))).filter(p => {
      try { return fs.existsSync(p) && fs.statSync(p).isDirectory(); } catch (_) { return false; }
    });
  }

  ipcMain.handle('models:scan', (e, dirs) => {
    try {
      const s = store.getSettings();
      return models.scanModels(dirs || s.modelDirs, { depth: s.modelScanDepth, limit: s.modelScanLimit });
    } catch (err) { return { error: err.message }; }
  });
  let liveCatalogPacks = modelCatalog.PACKS;
  async function loadLiveCatalog(force) {
    const s = store.getSettings();
    const r = await modelCatalogRemote.load({
      url: s.modelCatalogUrl,
      ttlSec: s.modelCatalogTtlSec,
      timeoutMs: s.modelCatalogTimeoutSec,
      cacheDir: store.dirs().data,
      fallback: modelCatalog.PACKS,
      force: !!force,
    });
    liveCatalogPacks = r.packs;
    return r;
  }

  ipcMain.handle('models:catalog', async (e, opts) => {
    try {
      const s = store.getSettings();
      const dirs = Array.from(new Set((s.modelDirs || []).concat(knownModelDirs())));
      const cat = await loadLiveCatalog(!!(opts && opts.force));
      return {
        ok: true,
        dir: modelDownloadDir(),
        knownDirs: knownModelDirs(),
        packs: modelCatalog.listWith(cat.packs, dirs, fs),
        catalog: {
          source: cat.source,
          fetchedAt: cat.fetchedAt,
          digest: cat.digest,
          error: cat.error || '',
          cachePath: cat.cachePath || '',
          remoteCount: cat.remoteCount || 0,
          url: s.modelCatalogUrl || '',
        },
      };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:download', async (e, opts) => {
    const id = String((opts && opts.id) || '');
    const cat = await loadLiveCatalog(false);
    const pack = modelCatalog.findIn(cat.packs, id);
    if (!pack) return { ok: false, error: '模型包不存在：' + id };
    const dir = String((opts && opts.dir) || modelDownloadDir());
    if (modelDownload.isCanceled(id)) return { ok: false, error: '已取消' };
    modelDownload.begin(id);
    try {
      const r = await modelDownload.downloadPack({
        id, dir, pack,
        settings: store.getSettings(),
        emit: d => { if (win && !win.isDestroyed()) win.webContents.send('models:download', d); },
        shouldStop: () => modelDownload.isCanceled(id),
      });
      return Object.assign({ ok: true }, r);
    } catch (err) {
      return { ok: false, error: err.message, id };
    } finally {
      modelDownload.end(id);
    }
  });
  ipcMain.handle('models:downloadCancel', (e, id) => modelDownload.cancel(String(id || '')));
  ipcMain.handle('models:openDir', (e, dir) => {
    const p = String(dir || modelDownloadDir());
    try { fs.mkdirSync(p, { recursive: true }); shell.openPath(p); return { ok: true, dir: p }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:importKnown', () => {
    try {
      const s = store.getSettings();
      const known = knownModelDirs();
      if (!known.length) return { ok: false, error: '未发现常见模型目录，请用「添加模型目录」手选' };
      const dirs = Array.from(new Set((s.modelDirs || []).concat(known)));
      const saved = store.saveSettings({ modelDirs: dirs });
      return { ok: true, dirs: saved.modelDirs };
    } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('models:profile', (e, file) => {
    try {
      const p = file || store.getSettings().chatModel;
      if (!p || !fs.existsSync(p)) return { ok: false, error: '模型文件不存在' };
      return { ok: true, profile: models.modelProfile(p, models.hardware()) };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:advice', (e, opts) => {
    try {
      const s = store.getSettings();
      const dirs = Array.from(new Set((s.modelDirs || []).concat(knownModelDirs())));
      const list = models.scanModels(dirs, { depth: s.modelScanDepth, limit: s.modelScanLimit });
      const profile = (opts && opts.profile) || s.modelProfile || 'auto';
      const hardware = models.hardware();
      const gpu = detectGpu();
      const out = modelAdvisor.advise({ hardware, gpu, models: list, profile });
      // 2026-12 最新搭配：按本机预算动态从强到弱选，不做固定档位限制。
      try { out.latest = modelPlan.build({ hardware, gpu, models: list }); } catch (e) { out.latest = { ok: false, error: e.message }; }
      return out;
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:addDir', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'] });
    if (r.canceled) return store.getSettings();
    const s = store.getSettings();
    const dirs = Array.from(new Set((s.modelDirs || []).concat(r.filePaths)));
    return store.saveSettings({ modelDirs: dirs });
  });
  ipcMain.handle('models:addFile', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'GGUF 模型', extensions: ['gguf'] }] });
    if (r.canceled) return store.getSettings();
    const s = store.getSettings();
    const dirs = Array.from(new Set((s.modelDirs || []).concat(r.filePaths)));
    return store.saveSettings({ modelDirs: dirs });
  });
  ipcMain.handle('models:discoverDefault', () => {
    // 不写死某个盘符：只扫描应用数据目录下的 models/，以及用户已添加的目录。
    const s = store.getSettings();
    const def = path.join(app.getPath('userData'), 'models');
    return models.scanModels(Array.from(new Set([def].concat(s.modelDirs || []))), { depth: s.modelScanDepth, limit: s.modelScanLimit });
  });
  ipcMain.handle('models:removeDir', (e, dir) => {
    const s = store.getSettings();
    return store.saveSettings({ modelDirs: (s.modelDirs || []).filter(x => x !== dir) });
  });
  ipcMain.handle('models:start', async (e, patch) => {
    try { return { ok: true, ...(await startChat(patch)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:stop', async () => { if (chatSvc) await chatSvc.stop(); return true; });
  ipcMain.handle('models:status', () => ({ chat: chatSvc ? chatSvc.info() : null, embed: embedSvc ? embedSvc.info() : null, rerank: rerankSvc ? rerankSvc.info() : null, hardware: models.hardware() }));
  ipcMain.handle('engine:list', () => engineSnapshot());
  ipcMain.handle('engine:probe', async (e, id) => probeEngine(id));
  ipcMain.handle('engine:packList', () => enginePacks.list(store.getSettings()));
  ipcMain.handle('engine:packInstall', async (e, id) => {
    try {
      const r = await enginePacks.install(id, store.getSettings(), {
        onProgress: p => { try { if (win && win.webContents) win.webContents.send('engine:packProgress', Object.assign({ id }, p)); } catch (_) {} },
      });
      return { ok: true, ...r, list: enginePacks.list(store.getSettings()) };
    } catch (err) { return { ok: false, error: (err && err.message) || String(err) }; }
  });
  ipcMain.handle('engine:packActivate', async (e, id) => {
    try {
      const patch = enginePacks.activate(id, store.getSettings());
      await stopLocalServices();
      const next = store.saveSettings(patch);
      resources.configure(next);
      models.resetBackendCache();
      return { ok: true, settings: next, list: enginePacks.list(next), engine: engineSnapshot() };
    } catch (err) { return { ok: false, error: (err && err.message) || String(err) }; }
  });
  ipcMain.handle('engine:packRemove', async (e, id) => {
    try {
      const s = store.getSettings();
      if (enginePacks.list(s).active === id) {
        await stopLocalServices();
        const nextCpu = store.saveSettings({ runtimeDir: '', gpuBackend: 'cpu' });
        resources.configure(nextCpu);
        models.resetBackendCache();
      }
      enginePacks.remove(id);
      return { ok: true, list: enginePacks.list(store.getSettings()) };
    } catch (err) { return { ok: false, error: (err && err.message) || String(err) }; }
  });
  ipcMain.handle('roles:list', () => roleMatrix.list(store.getSettings(), {
    auxStatus: auxModel.status(),
    engine: engineSnapshot().active,
    diffusion: diffusion.status(store.getSettings()),
    audio: Object.assign({}, audioEngine.status(store.getSettings()), {
      python: musicService.status(store.getSettings()),
    }),
  }));
  ipcMain.handle('diffusion:status', () => diffusion.status(store.getSettings()));
  ipcMain.handle('diffusion:videoStatus', () => diffusion.videoStatus(store.getSettings()));
  ipcMain.handle('diffusion:models', () => {
    const s = store.getSettings();
    const roots = Array.from(new Set((s.modelDirs || []).concat([path.join(app.getPath('userData'), 'models'), path.join(app.getPath('userData'), 'diffusion')]))).filter(Boolean);
    return diffusion.listModels(roots);
  });
  ipcMain.handle('audio:status', () => {
    const s = store.getSettings();
    return Object.assign({}, audioEngine.status(s), { python: musicService.status(s) });
  });
  ipcMain.handle('audio:models', () => audioEngine.scanModels(store.getSettings()));
  ipcMain.handle('roles:hash', async (e, role, which) => {
    try { return await roleMatrix.hash(store.getSettings(), role, which); }
    catch (err) { return { ok: false, error: (err && err.message) || String(err) }; }
  });
  ipcMain.handle('aux:status', () => auxModel.status());
  ipcMain.handle('aux:stop', async () => { await auxModel.stop(); return true; });
  ipcMain.handle('aux:test', async (e, roles) => {
    const s = store.getSettings();
    const list = Array.isArray(roles) && roles.length ? roles : Object.keys(auxModel.status());
    const out = [];
    for (const r of list) out.push(await auxModel.ping(s, r, { keep: false }));
    return { ok: out.every(x => x.ok), results: out };
  });
  ipcMain.handle('models:embedStart', async (e, patch) => {
    try { return { ok: true, ...(await startEmbed(patch)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:embedStop', async () => { if (embedSvc) await embedSvc.stop(); return true; });
  ipcMain.handle('models:rerankStart', async (e, patch) => {
    try { return { ok: true, ...(await startRerank(patch)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:rerankStop', async () => { if (rerankSvc) await rerankSvc.stop(); return true; });
  ipcMain.handle('models:rerankTest', async () => {
    try {
      const base = await ensureRerank();
      if (!base) return { ok: false, error: '本地重排未启用或没有配置模型' };
      const res = await fetch(base + '/rerank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: '本地模型工具调用',
          documents: ['llama.cpp 在本地运行 GGUF 模型并支持工具调用。', '今天适合去公园散步。'],
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      return { ok: true, base, result: data };
    } catch (err) { return { ok: false, error: err.message }; }
  });

  registerSessionsIpc({ ipcMain, store, dialog, getWin: () => win, path, os });
  registerChatIpc({
    ipcMain, store, path, fs, dialog,
    getWin: () => win, getChatSvc: () => chatSvc, startChat, ensureChat, ensureRerank,
    growChatContext, chatBase, embedBase,
    models, agent, research, deepResearch, kb, intent,
    contextPlan, orchestrator, auxModel, enginePacks,
    fetchText, tzFor, plainMath, kbRefs, dataDir,
    outsideWriteApproved, aborts,
  });

  ipcMain.handle('research:search', async (e, q) => {
    const s = store.getSettings();
    try {
      const r = await research.collect(q, {
        fetchText, settings: s, sources: s.searchSources, maxPages: 5, pages: s.searchPages,
        budget: 60000, siteBlacklist: s.siteBlacklist,
      });
      return { ok: true, ...r };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('research:health', async (e, q) => {
    const s = store.getSettings();
    try {
      const health = await research.searchHealth(q || 'llama.cpp', { fetchText, settings: s, sources: s.searchSources });
      return { ok: health.some(x => x.ok), health };
    } catch (err) { return { ok: false, error: err.message, health: [] }; }
  });

  registerKbIpc({ ipcMain, kb, dialog, getWin: () => win, shell, fs, path, getBase: embedBase });

  registerWorkspaceIpc({ ipcMain, store, dialog, getWin: () => win, runner });

  ipcMain.handle('tts:speak', async (e, { text }) => {
    try {
      const s = store.getSettings();
      const ext = String(s.ttsFormat || 'mp3').replace(/[^a-z0-9]/gi, '') || 'mp3';
      const dir = path.join(dataDir(), 'tts');
      fs.mkdirSync(dir, { recursive: true });
      const out = path.join(dir, 'speak-' + Date.now() + '.' + ext);
      const r = await media.tts(String(text || ''), out, { settings: s });
      if (!fs.existsSync(out)) return { ok: false, error: (r && r.error) || '没有生成语音' };
      const mime = ext === 'wav' ? 'audio/wav' : ext === 'flac' ? 'audio/flac' : 'audio/mpeg';
      return { ok: true, data: 'data:' + mime + ';base64,' + fs.readFileSync(out).toString('base64'), engine: r.engine };
    } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('voice:transcribe', async (e, { data, mime }) => {
    try {
      const raw = String(data || '').replace(/^data:[^,]*,/, '');
      if (!raw) return { ok: false, error: '没有音频数据' };
      const buf = Buffer.from(raw, 'base64');
      if (buf.length > 40 * 1024 * 1024) return { ok: false, error: '录音超过 40MB' };
      const st = store.getSettings();
      const dir = path.join(dataDir(), 'voice');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = Date.now();
      const local = audioEngine.speechStatus(st, 'asr');
      const asrPref = String(st.asrEngine || 'auto');
      if (local.ready && (asrPref === 'auto' || asrPref === 'local')) {
        try {
          const rawFile = path.join(dir, 'voice-' + stamp + '.input');
          fs.writeFileSync(rawFile, buf);
          const wav = await media.decodeToWav(rawFile);
          try {
            const r = await audioEngine.runSpeech('asr', st, {
              audio: wav,
              audioDurationSec: Math.max(0, (fs.statSync(wav).size - 44) / 32000),
              language: st.asrLanguage || 'auto',
              timeoutSec: st.asrLocalTimeoutSec,
            }, { workspace: dir });
            if (r.ok && r.text) return { ok: true, text: r.text, engine: r.engine || '本地 audio.cpp · Qwen3-ASR' };
          } finally {
            try { fs.unlinkSync(wav); } catch (_) {}
            try { fs.unlinkSync(rawFile); } catch (_) {}
          }
        } catch (e) { /* 本地模型失败时继续走专用模型或系统识别 */ }
      }
      if (String(st.asrModel || '').trim() || String(st.auxModel || '').trim()) {
        try {
          const text = await auxModel.transcribeAudio(raw, st, mime || 'audio/wav', String(st.asrModel || '').trim() ? 'asr' : 'media');
          if (text && text.trim()) return { ok: true, text: text.trim(), engine: String(st.asrModel || '').trim() ? '专用语音模型' : '辅助多模态模型' };
        } catch (e) { /* 专用模型不可用时继续走 Windows 离线识别 */ }
      }
      const wav = path.join(dir, 'voice-' + stamp + '.wav');
      const outTxt = path.join(dir, 'voice-' + stamp + '.txt');
      const ps1 = path.join(dir, 'stt-' + stamp + '.ps1');
      fs.writeFileSync(wav, buf);
      const esc = (p) => String(p).replace(/'/g, "''");
      fs.writeFileSync(ps1, [
        "$ErrorActionPreference='Stop'",
        'Add-Type -AssemblyName System.Speech',
        '$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine',
        `$rec.SetInputToWaveFile('${esc(wav)}')`,
        '$rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))',
        '$result = $rec.Recognize()',
        'if ($null -eq $result) { throw "没有识别到语音，请靠近麦克风重说" }',
        `[IO.File]::WriteAllText('${esc(outTxt)}', $result.Text, (New-Object System.Text.UTF8Encoding($false)))`,
        '$rec.Dispose()',
      ].join('\r\n'), 'utf8');
      const r = await runner.runCommand(`powershell -NoProfile -ExecutionPolicy Bypass -File "${ps1}"`, dir, 90000);
      const text = fs.existsSync(outTxt) ? fs.readFileSync(outTxt, 'utf8').trim() : '';
      try { fs.unlinkSync(ps1); } catch (_) {}
      if (!text) return { ok: false, error: (r.output || '没有识别到语音').slice(0, 500) };
      return { ok: true, text, engine: 'Windows 离线语音识别（zh-CN）' };
    } catch (err) { return { ok: false, error: err.message }; }
  });  ipcMain.handle('check:run', async () => {
    const s = store.getSettings();
    ensureAdblock();
    const out = [];
    const rm = resources.manifest(s);
    for (const a of rm.assets) out.push({ name: a.name, ok: a.ok, detail: a.ok ? a.path : '缺失' + (a.required ? '（必需）' : '（可选）') });
    out.push({ name: '模型文件', ok: !!s.chatModel && fs.existsSync(s.chatModel), detail: s.chatModel || '未选择' });
    if (s.chatModel && fs.existsSync(s.chatModel)) {
      try {
        const p = models.modelProfile(s.chatModel, models.hardware());
        out.push({ name: '模型适配', ok: p.stars >= 3, detail: `${'★'.repeat(p.stars)}${'☆'.repeat(5 - p.stars)} · ${p.arch} · 建议 ctx ${p.recommendedCtx} / 线程 ${p.threads}` + (p.warnings.length ? ' · ' + p.warnings.join('；') : '') });
      } catch (err) { out.push({ name: '模型适配', ok: false, detail: err.message }); }
    }
    const wi = store.workspaceInfo();
    out.push({ name: '工作区', ok: fs.existsSync(wi.effective), detail: wi.effective + '（' + wi.source + '）' + (wi.fallbackUsed ? ' · 设置路径不可用已回退' : '') });
    out.push({ name: '数据目录', ok: fs.existsSync(store.dirs().data), detail: store.dirs().data });
    out.push({ name: '广告规则', ok: adblock.count > 0, detail: adblock.count + ' 条网络规则（' + adblock.domains.size + ' 域名 · ' + adblock.rules.length + ' 正则） · 已拦 ' + adblock.blocked });
    try {
      const health = await research.searchHealth('llama.cpp', { fetchText, settings: s, sources: s.searchSources });
      const ok = health.filter(x => x.ok).length;
      out.push({ name: '联网检索', ok: ok > 0, detail: ok + '/' + health.length + ' 路可用' });
      for (const h of health) out.push({ name: '  ' + h.name, ok: h.ok, detail: h.ok ? h.count + ' 条 · ' + h.ms + 'ms · ' + String(h.sample || '').slice(0, 60) : (h.error || '0 条') + ' · ' + h.ms + 'ms' });
    } catch (e) {
      out.push({ name: '联网检索', ok: false, detail: e.message });
    }
    out.push({ name: '模型服务', ok: !!chatBase(), detail: chatBase() ? chatBase() : '未加载（模型文件正常时可手动加载）' });
    out.push({ name: '本地 API', ok: !!localApiServer, detail: localApiServer ? '监听 ' + s.apiHost + ':' + s.apiPort : '未开启' });
    try {
      const ps1 = path.join(dataDir(), 'check-stt.ps1');
      fs.writeFileSync(ps1, [
        "$ErrorActionPreference='Stop'",
        'Add-Type -AssemblyName System.Speech',
        '([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | ForEach-Object { $_.Culture.Name }) -join ","',
      ].join('\r\n'), 'utf8');
      const r = await runner.runCommand(`powershell -NoProfile -ExecutionPolicy Bypass -File "${ps1}"`, dataDir(), 20000);
      try { fs.unlinkSync(ps1); } catch (_) {}
      out.push({ name: '离线语音识别', ok: /zh-CN/i.test(r.output || ''), detail: (r.output || '未检测到中文识别器').trim() });
    } catch (e) { out.push({ name: '离线语音识别', ok: false, detail: e.message }); }
    return out;
  });

  ipcMain.handle('backup:export', async () => {
    const s = store.getSettings();
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(dataDir(), 'AI码匠备份-' + new Date().toISOString().slice(0, 10) + '.zip'), filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    if (r.canceled) return { ok: false };
    const tmp = path.join(os.tmpdir(), 'aicoder-backup-' + Date.now());
    fs.mkdirSync(tmp, { recursive: true });
    try {
      fs.copyFileSync(path.join(dataDir(), 'settings.json'), path.join(tmp, 'settings.json'));
      fs.cpSync(store.dirs().sessions, path.join(tmp, 'sessions'), { recursive: true });
      fs.cpSync(store.dirs().kb, path.join(tmp, 'knowledge'), { recursive: true });
      let includeWorkspace = !!s.backupWorkspace;
      let workspaceBytes = 0;
      if (includeWorkspace) {
        workspaceBytes = dirSize(store.workspace());
        const capMb = Number(s.backupWorkspaceCapMb);
        if (capMb > 0 && workspaceBytes > capMb * 1024 * 1024) includeWorkspace = false;
      }
      if (includeWorkspace) fs.cpSync(store.workspace(), path.join(tmp, 'workspace'), { recursive: true });
      fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify({
        app: 'AI码匠 PC', version: 1, createdAt: new Date().toISOString(),
        includeWorkspace, workspaceBytes, sessions: true, knowledge: true,
      }, null, 2), 'utf8');
      const ps = `Compress-Archive -Path '${tmp.replace(/'/g, "''")}\\*' -DestinationPath '${r.filePath.replace(/'/g, "''")}' -Force`;
      const x = await runner.runCommand('powershell -NoProfile -Command "' + ps.replace(/"/g, '\\"') + '"', tmp, 120000);
      return { ok: x.ok, path: r.filePath, includeWorkspace, workspaceBytes, output: x.output };
    } catch (err) { return { ok: false, error: err.message }; }
    finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {} }
  });

  ipcMain.handle('backup:import', async () => {
    const pick = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'AI码匠备份', extensions: ['zip'] }] });
    if (pick.canceled) return { ok: false };
    const zipFile = pick.filePaths[0];
    const tmp = path.join(os.tmpdir(), 'aicoder-restore-' + Date.now());
    fs.mkdirSync(tmp, { recursive: true });
    try {
      const ps1 = path.join(tmp, 'unzip.ps1');
      const esc = (p) => String(p).replace(/'/g, "''");
      fs.writeFileSync(ps1, [
        "$ErrorActionPreference='Stop'",
        `$z=[IO.Compression.ZipFile]::OpenRead('${esc(zipFile)}')`,
        '$sum=0',
        'foreach($e in $z.Entries){ if($e.FullName.Contains("..") -or [IO.Path]::IsPathRooted($e.FullName)){ throw "压缩包包含越界路径：$($e.FullName)" }; if($e.Length -gt 67108864){ throw "单个条目超过 64MB：$($e.FullName)" }; $sum += $e.Length }',
        'if($sum -gt 2147483648){ throw "压缩包超过 2GB，已拒绝" }',
        '$z.Dispose()',
        `Expand-Archive -LiteralPath '${esc(zipFile)}' -DestinationPath '${esc(tmp)}' -Force`,
      ].join('\r\n'), 'utf8');
      const x = await runner.runCommand(`powershell -NoProfile -ExecutionPolicy Bypass -File "${ps1}"`, tmp, 120000);
      if (!x.ok) return { ok: false, error: (x.output || '解压失败').slice(0, 800) };
      const manifest = fs.existsSync(path.join(tmp, 'manifest.json')) ? store.readJson(path.join(tmp, 'manifest.json'), {}) : {};
      if (!manifest.app || manifest.app !== 'AI码匠 PC') return { ok: false, error: '不是 AI码匠 备份包' };
      if (fs.existsSync(path.join(tmp, 'settings.json'))) {
        const imported = store.readJson(path.join(tmp, 'settings.json'), {});
        const keep = ['modelDirs', 'chatModel', 'mmproj', 'embeddingModel'];
        // 模型路径是本机相关的，保留本机设置，不盲目覆盖
        for (const k of keep) delete imported[k];
        store.saveSettings(imported);
      }
      if (fs.existsSync(path.join(tmp, 'sessions'))) fs.cpSync(path.join(tmp, 'sessions'), store.dirs().sessions, { recursive: true, force: true });
      if (fs.existsSync(path.join(tmp, 'knowledge'))) fs.cpSync(path.join(tmp, 'knowledge'), store.dirs().kb, { recursive: true, force: true });
      if (manifest.includeWorkspace && fs.existsSync(path.join(tmp, 'workspace'))) {
        const ws = store.workspace();
        fs.cpSync(path.join(tmp, 'workspace'), ws, { recursive: true, force: true });
      }
      return { ok: true, includeWorkspace: !!manifest.includeWorkspace, importedSettings: fs.existsSync(path.join(tmp, 'settings.json')) };
    } catch (err) { return { ok: false, error: err.message }; }
    finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {} }
  });

  registerSystemIpc({ ipcMain, shell, clipboard, adblock });
  registerPanelsIpc({ ipcMain, root: __dirname });
  registerCheckpointsIpc({ ipcMain });
  registerReceiptsIpc({ ipcMain });
  registerMcpGuardIpc({ ipcMain, store });
  registerSkillsIpc({ ipcMain, dialog, shell, store });

  ipcMain.handle('localapi:start', async () => {
    if (localApiServer) return { ok: true, port: store.getSettings().apiPort, host: store.getSettings().apiHost };
    const s = store.getSettings();
    const port = Number(s.apiPort) || 11434;
    const host = s.apiHost || '0.0.0.0';
    localApiServer = http.createServer(async (req, res) => {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      };
      for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
      if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
      const token = store.getSettings().apiToken;
      if (token && req.headers.authorization !== 'Bearer ' + token) {
        res.statusCode = 401; res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: { message: 'Invalid API token', type: 'invalid_request_error' } })); return;
      }
      try {
        if (req.url === '/health') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, model: chatSvc ? chatSvc.info() : null })); return;
        }
        if (req.url === '/v1/models' && req.method === 'GET') {
          const active = engineSnapshot().active;
          const m = active.model || 'local';
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ object: 'list', data: [{ id: m, object: 'model', owned_by: active.label || 'AI码匠', created: Math.floor((chatSvc && chatSvc.startedAt || Date.now()) / 1000) }] })); return;
        }
        if (req.url === '/v1/chat/completions' && req.method === 'POST') {
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (raw.length > 2 * 1024 * 1024) throw new Error('请求体超过 2MB'); }
          let body = {};
          try { body = JSON.parse(raw || '{}'); } catch (_) { throw new Error('请求体不是合法 JSON'); }
          if (!body.messages || !Array.isArray(body.messages)) throw new Error('缺少 messages');
          const st = store.getSettings();
          let target = engineRegistry.requestTarget(st, { localBase: chatBase() });
          if (!target.base) {
            await ensureChat();
            target = engineRegistry.requestTarget(st, { localBase: chatBase() });
          }
          if (!target.base || !target.url) throw new Error('模型没有加载');
          const remote = target.remote;
          const upstream = Object.assign({}, body, {
            model: target.model,
            stream: !!body.stream,
            max_tokens: Number(body.max_tokens) > 0 ? Number(body.max_tokens) : undefined,
          });
          if (!upstream.chat_template_kwargs) {
            const th = thinking.resolve(st, remote ? thinking.classify({ name: st.remoteModel }) : models.thinkingFor(st.chatModel), {
              ctx: st.ctx, backend: models.backendInfo(),
            });
            if (th.requestKwargs) upstream.chat_template_kwargs = th.requestKwargs;
            if (remote && th.profile.supportsEffort && th.effort !== 'default') upstream.reasoning_effort = th.effort;
          }
          if (!upstream.max_tokens) delete upstream.max_tokens;
          const r = await fetch(target.url, {
            method: 'POST', headers: target.headers, body: JSON.stringify(upstream),
          });
          if (!r.ok) {
            const t = await r.text().catch(() => '');
            res.statusCode = r.status; res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ error: { message: t || ('HTTP ' + r.status), type: 'upstream_error' } })); return;
          }
          if (body.stream) {
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Connection', 'keep-alive');
            const reader = r.body.getReader();
            const dec = new TextDecoder();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              res.write(dec.decode(value, { stream: true }));
            }
            res.end(); return;
          }
          res.setHeader('Content-Type', 'application/json');
          res.end(await r.text());
          return;
        }
        res.statusCode = 404; res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: { message: 'not found' } }));
      } catch (err) {
        res.statusCode = 500; res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: { message: err.message, type: 'server_error' } }));
      }
    });
    await new Promise((resolve, reject) => {
      localApiServer.once('error', reject);
      localApiServer.listen(port, host, resolve);
    }).catch((err) => {
      try { localApiServer.close(); } catch (_) {}
      localApiServer = null;
      throw err;
    });
    return { ok: true, port, host };
  });
  ipcMain.handle('localapi:stop', async () => {
    if (localApiServer) await new Promise(r => localApiServer.close(r));
    localApiServer = null; return true;
  });
}

async function remoteChat({ base, key, model, messages, settings, signal, onDelta }) {
  const url = /\/chat\/completions$/i.test(base) ? base : (/\/v1$/i.test(base) ? base + '/chat/completions' : base + '/v1/chat/completions');
  const body = { model, messages, stream: true, temperature: Number(settings.temperature) || 0.7 };
  const th = thinking.resolve(settings, thinking.classify({ name: model }), { ctx: settings.ctx, backend: models.backendInfo() });
  if (th.requestKwargs) body.chat_template_kwargs = th.requestKwargs;
  if (th.profile.supportsEffort && th.effort !== 'default') body.reasoning_effort = th.effort;
  if (Number(settings.maxTokens) > 0) body.max_tokens = Number(settings.maxTokens);
  const res = await fetch(url, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { Authorization: 'Bearer ' + key } : {}),
    body: JSON.stringify(body), signal,
  });
  if (!res.ok) throw new Error('远端 HTTP ' + res.status + ' ' + (await res.text().catch(() => '')));
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''; let full = '';
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      const s = line.trim(); if (!s.startsWith('data:')) continue;
      const d = s.slice(5).trim(); if (d === '[DONE]') continue;
      try { const j = JSON.parse(d); const c = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content; if (c) { full += c; onDelta && onDelta(full, c); } } catch (_) {}
    }
  }
  return full;
}

function startDebugServer() {
  const port = 8790;
  const srv = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      if (req.url === '/shot' && win) {
        win.show();
        win.webContents.invalidate();
        await new Promise(r => setTimeout(r, 120));
        const img = await win.capturePage();
        res.setHeader('Content-Type', 'image/png');
        res.end(img.toPNG());
        return;
      }
      if (req.url === '/state' && win) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ settings: store.getSettings(), chat: chatSvc ? chatSvc.info() : null, embed: embedSvc ? embedSvc.info() : null }));
        return;
      }
      if (req.url === '/eval' && req.method === 'POST' && win) {
        let body = '';
        req.on('data', d => body += d);
        req.on('end', async () => {
          try {
            const out = await win.webContents.executeJavaScript(body, true);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, result: out }));
          } catch (e) {
            res.statusCode = 500; res.end(JSON.stringify({ ok: false, error: e.message }));
          }
        });
        return;
      }
      res.statusCode = 404; res.end('not found');
    } catch (e) { res.statusCode = 500; res.end(e.message); }
  });
  srv.on('error', (e) => {
    // 调试端口被占只影响调试接口，不能把整个主进程弹窗打断。
    if (e && e.code !== 'EADDRINUSE') console.error('[debug server]', e.message);
  });
  srv.listen(port, '127.0.0.1');
}

app.whenReady().then(async () => {
  store.init(app);
  let bootSettings = store.getSettings();
  const runtimeFix = enginePacks.normalizeSettings(bootSettings);
  if (runtimeFix.patch) bootSettings = store.saveSettings(runtimeFix.patch);
  resources.configure(bootSettings);
  // 检查点存放在应用数据目录，不往用户仓库写东西；新快照生成后通知界面刷新。
  try {
    checkpoints.configure(path.join(store.dirs().data, 'checkpoints'), {
      onChange: m => {
        for (const w of BrowserWindow.getAllWindows()) {
          try { w.webContents.send('checkpoint:new', m); } catch (_) {}
        }
      },
    });
  } catch (e) {
    console.error('[checkpoints]', e.message);
  }
  // 工具收据：按请求 runId 记录每个工具的耗时、成败与输出规模，长任务出问题可按请求回放。
  try {
    receipts.configure(path.join(store.dirs().data, 'receipts'));
    receipts.prune(Number((store.getSettings() || {}).receiptKeepDays) || 14);
  } catch (e) {
    // 收据只是诊断用途，初始化失败不能连累窗口起不来
    console.error('[receipts]', e.message);
  }
  // MCP 工具审批：第三方服务器挂进来的工具默认不可静默调用，按项目记住用户的选择。
  try {
    mcpGuard.configure(path.join(store.dirs().data, 'mcp'));
    mcpGuard.setConfirm(async (req) => {
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
      const detail = [
        '风险类别：' + (req.kindLabel || '未知') + (req.kindHint ? '（' + req.kindHint + '）' : ''),
        '服务器：' + req.server,
        '工具：' + req.tool,
        '项目：' + req.workspace,
        req.flags.length ? '注意：' + req.flags.join('、') : '',
        '',
        '本次传入参数：',
        req.argsPreview,
      ].filter(Boolean).join('\n');
      // 写/删/执行/联网 不给“整台服务器敞开”这个选项，避免一键把未知工具全放行
      const wide = req.allowServerWide !== false;
      const opts = {
        type: 'question',
        title: 'MCP 工具调用 · ' + (req.kindLabel || '未知风险'),
        message: '外部 MCP 工具要执行：' + req.tool + '（' + (req.kindLabel || '未知风险') + '）',
        detail,
        buttons: wide
          ? ['仅此次', '本项目允许', '本项目该服务器全部', '拒绝']
          : ['仅此次', '本项目只放行这个工具', '拒绝'],
        defaultId: 0,
        cancelId: wide ? 3 : 2,
        noLink: true,
      };
      const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
      if (wide) return ['once', 'project', 'server', 'no'][r.response] || 'no';
      return ['once', 'project', 'no'][r.response] || 'no';
    });
  } catch (e) {
    console.error('[mcp-guard]', e.message);
  }
  // 上次被强杀留下的推理/音频/扩散进程会继续占内存和文件锁，启动时先清掉本程序运行时目录里的孤儿。
  // 注意引擎可能从 runtime\llama、runtime\audio、runtime\sd 启动，也可能来自 runtime\packs\<包名>\llama，
  // 所以按整个 runtime 根目录归属判断，避免只认固定子目录时漏掉 GPU 引擎包里的进程。
  const runtimeDirs = [path.join(__dirname, 'runtime')];
  await reaper.reapStaleEngines(runtimeDirs).then(list => {
    if (list.length) console.log('[reaper] 已清理残留引擎进程', list.map(x => x.name + '#' + x.pid).join(', '));
  }).catch(() => {});
  // 再起一个独立看门进程：本次运行中被强杀时，不用等下次启动，立刻回收引擎进程。
  supervisor.start(runtimeDirs, {
    onStart: pid => console.log('[watchdog] 看门进程已启动 pid=' + pid),
    onError: e => console.error('[watchdog]', e.message),
  });
  models.resetBackendCache();
  toolbox.reload();
  refreshMcpTools(store.getSettings()).catch(e => console.error('[mcp]', e.message));
  toolbox.ensureOptional(store.getSettings()).then(r => {
    if (r && r.count) console.log('[toolbox] 首次启动下载工具', r.count);
  });
  setupAdblock();
  setupResearchSession();
  registerIpc();
  createWindow();
  if (process.env.AICODER_DEBUG === '1') startDebugServer();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => {
  if (chatSvc) chatSvc.stop();
  if (embedSvc) embedSvc.stop();
  if (rerankSvc) rerankSvc.stop();
  auxModel.stop();
  musicService.stop();
  mcp.stopAll();
  if (localApiServer) localApiServer.close();
});
