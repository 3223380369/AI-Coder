'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, session, net, clipboard, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn, execFileSync } = require('child_process');

const store = require('./core/store');
const models = require('./core/models');
const thinking = require('./core/thinking');
const auxModel = require('./core/auxmodel');
const mcp = require('./core/mcp');
const research = require('./core/research');
const deepResearch = require('./tools/deep_research');
const kb = require('./core/kb');
const intent = require('./core/intent');
const modelAdvisor = require('./core/model-advisor');
const modelCatalog = require('./core/model-catalog');
const modelDownload = require('./core/model-download');
const toolchains = require('./core/toolchains');
const resources = require('./core/resources');
const paths = require('./core/paths');

function mcpName(s) {
  return String(s || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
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
  return (hits || []).map((h, i) => ({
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

async function startChat(patch) {
  const s = Object.assign(store.getSettings(), patch || {});
  if (!s.chatModel) throw new Error('还没有选择模型，去「设置 → 模型」添加 GGUF 文件');
  chatSvc = chatSvc || new models.LlamaService('chat');
  chatSvc.removeAllListeners('status');
  chatSvc.on('status', st => win && win.webContents.send('model:status', st));
  const r = await chatSvc.start({
    model: s.chatModel, ctx: models.effectiveCtx(s, 16384), gpuLayers: models.effectiveGpuLayers(s.gpuLayers), threads: s.threads,
    batch: s.batch, mmproj: s.mmproj, port: s.port, kind: 'chat',
    loadTimeoutSec: s.modelLoadTimeoutSec, stopTimeoutSec: s.modelStopTimeoutSec,
    settings: s,
  });
  return Object.assign({}, r, { hardware: models.hardware() });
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
  if (chatBase()) return chatBase();
  const s = store.getSettings();
  if (s.provider === 'remote' && s.remoteBase) return s.remoteBase;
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
    setupResearchSession();
    const pack = await toolbox.ensureOptional(s);
    refreshMcpTools(s).catch(e => console.error('[mcp]', e.message));
    const tools = toolbox.all().map(t => ({ name: t.name, description: t.description, source: t.source }));
    return Object.assign({}, s, { toolPack: pack, tools });
  });

  ipcMain.handle('tools:list', () => toolbox.all().map(t => ({ name: t.name, description: t.description, source: t.source })));
  ipcMain.handle('ledger:list', (e, limit) => taskLedger.list(store.getSettings(), store.workspace(), limit));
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

  ipcMain.handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled ? '' : r.filePaths[0];
  });
  ipcMain.handle('dialog:file', async (e, opts) => {
    const r = await dialog.showOpenDialog(win, Object.assign({ properties: ['openFile'] }, opts || {}));
    return r.canceled ? '' : r.filePaths[0];
  });
  ipcMain.handle('dialog:save', async (e, opts) => {
    const r = await dialog.showSaveDialog(win, opts || {});
    return r.canceled ? '' : r.filePath;
  });
  ipcMain.handle('dialog:media', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择音频或视频（本地离线转写，不上传）',
      properties: ['openFile'],
      filters: [
        { name: '音频/视频', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'wma', 'amr', 'mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'm4v', 'ts'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    });
    return r.canceled ? '' : r.filePaths[0];
  });
  ipcMain.handle('media:transcribe', async (e, p) => {
    try {
      const send = (text) => { if (win && !win.isDestroyed()) win.webContents.send('media:progress', { file: path.basename(String(p || '')), text }); };
      const r = await media.transcribe(p, { onProgress: send });
      const dir = path.join(dataDir(), 'transcripts');
      try {
        fs.mkdirSync(dir, { recursive: true });
        const base = path.basename(String(p || 'media')).replace(/\.[^.]+$/, '');
        fs.writeFileSync(path.join(dir, base + '-' + Date.now() + '.txt'), r.text, 'utf8');
      } catch (_) {}
      return r;
    } catch (err) { return { ok: false, error: err.message }; }
  });

  // ---- 本地音视频生成（TTS / 图+音频合成视频 / 抽帧 / 媒体信息）----
  ipcMain.handle('dialog:mediaAction', async () => {
    const r = await dialog.showMessageBox(win, {
      type: 'question',
      title: '本地音视频工具',
      message: '要做什么？（全部离线，不上传）',
      buttons: ['文字转语音', '图片+文字生成视频', '视频抽帧', '查看媒体信息', 'AI 分镜视频（文生图+旁白）', '取消'],
      cancelId: 5, defaultId: 0, noLink: true
    });
    return r.response;
  });
  ipcMain.handle('media:tts', async (e, text, outFile, opts) => {
    try { return await media.tts(text, outFile, Object.assign({}, opts || {}, { settings: store.getSettings() })); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('media:probe', async (e, p) => {
    try { return await media.probe(p); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('media:frames', async (e, p, dir, opts) => {
    try {
      const send = (n, all) => { if (win && !win.isDestroyed()) win.webContents.send('media:progress', { file: path.basename(String(p || '')), text: `抽帧 ${n}/${all}…` }); };
      return await media.extractFrames(p, dir, opts || {});
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('media:makeVideo', async (e, image, audio, outFile, opts) => {
    try { return await media.makeVideo(image, audio, outFile, opts || {}); } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('media:narrationVideo', async (e, text, image, outFile, opts) => {
    try { return await media.narrationVideo(text, image, outFile, opts || {}); } catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('media:aiVideo', async (e, payload) => {
    try {
      const s = store.getSettings();
      const ws = store.workspace();
      const stamp = Date.now();
      const innerOut = 'out/video-ai-' + stamp + '.mp4';
      const r = await toolbox.run('video_generate', Object.assign({}, payload || {}, { out: innerOut }), {
        workspace: ws,
        settings: s,
      });
      if (!r || !r.ok) return { ok: false, error: (r && r.output) || 'video_generate 工具未加载' };
      let file = path.join(ws, innerOut);
      const wanted = String((payload && payload.out) || '').trim();
      if (wanted) {
        try {
          fs.mkdirSync(path.dirname(wanted), { recursive: true });
          if (path.resolve(wanted) !== path.resolve(file)) fs.copyFileSync(file, wanted);
          file = wanted;
        } catch (err) { return { ok: false, error: '复制视频失败：' + err.message }; }
      }
      return { ok: true, file, bytes: fs.statSync(file).size, output: r.output };
    } catch (err) { return { ok: false, error: err.message }; }
  });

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
    const candidates = []
      .concat(s.modelDirs || [])
      .concat(envDirs)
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
  ipcMain.handle('models:catalog', () => {
    try {
      const s = store.getSettings();
      const dirs = Array.from(new Set((s.modelDirs || []).concat(knownModelDirs())));
      return { ok: true, dir: modelDownloadDir(), knownDirs: knownModelDirs(), packs: modelCatalog.list(dirs, fs) };
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('models:download', async (e, opts) => {
    const id = String((opts && opts.id) || '');
    if (!modelCatalog.get(id)) return { ok: false, error: '模型包不存在：' + id };
    const dir = String((opts && opts.dir) || modelDownloadDir());
    if (modelDownload.isCanceled(id)) return { ok: false, error: '已取消' };
    modelDownload.begin(id);
    try {
      const r = await modelDownload.downloadPack({
        id, dir,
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
      return modelAdvisor.advise({ hardware: models.hardware(), gpu: detectGpu(), models: list, profile });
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

  ipcMain.handle('sessions:list', () => store.listSessions());
  ipcMain.handle('sessions:get', (e, id) => store.getSession(id));
  ipcMain.handle('sessions:save', (e, { id, messages, title }) => store.saveSession(id, messages, title));
  ipcMain.handle('sessions:new', () => store.saveSession(store.newId(), [], '新对话'));
  ipcMain.handle('sessions:delete', (e, id) => store.removeSession(id));
  ipcMain.handle('sessions:rename', (e, { id, title }) => {
    try { return { ok: true, ...(store.renameSession(id, title)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('sessions:export', async (e, id) => {
    try {
      const entry = (store.listSessions().items || []).find(x => x.id === id);
      const name = (entry && entry.title || '对话').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
      const r = await dialog.showSaveDialog(win, { defaultPath: path.join(os.homedir(), 'Desktop', name + '.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (r.canceled) return { ok: false };
      return store.exportSession(id, r.filePath);
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('sessions:restore', (e, file) => store.restoreSession(file));
  ipcMain.handle('sessions:trash', () => store.listTrash());
  ipcMain.handle('sessions:purge', (e, file) => {
    try { return { ok: true, ...(store.purgeTrash(file)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('sessions:purgeAll', () => {
    try { return store.purgeAllTrash(); }
    catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('chat:send', async (e, payload) => {
    if (!payload || (typeof payload.text !== 'string' && !(Array.isArray(payload.attachments) && payload.attachments.length))) {
      return { id: (payload && payload.id) || ('r' + Date.now()), error: '请求格式错误：缺少 text' };
    }
    const id = payload.id || ('r' + Date.now());
    const s = store.getSettings();
    let base = chatBase();
    try {
      if (s.provider === 'remote' && s.remoteBase) {
        base = s.remoteBase.replace(/\/+$/, '');
      } else {
        base = await ensureChat();
      }
      if (!base) throw new Error('模型没有启动，去设置里加载模型');
      const tz = tzFor(payload.text);
      let extra = '\n\n[系统时间]\n当前本机时间：' + new Intl.DateTimeFormat('zh-CN', {
        timeZone: tz.zone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false,
      }).format(new Date()) + `（${tz.label}，时区 ${tz.zone}）。日期/时间类问题以这个时间为准。`
        + '\n\n[格式] 数学与价格换算不要使用 LaTeX、$、\\frac、\\text；直接用普通文字和 × ÷ ≈ 写出来。';
      let sources = [];
      let researchResult = null;
      let directLocalSources = [];
      let researchDone = false;
      let quickFact = false;
      // 纯时间问题不需要联网：早上问“纽约现在几点”时不能拿北京时间硬答。
      const timeOnly = /现在几点|几点|现在时间|当前时间|今天几号|今天星期几|今天日期|日期是|星期几/i.test(payload.text);
      if (timeOnly) quickFact = true;
      // 本地代码/项目任务不应该因为“联网”开关被提前抓网页：会污染上下文，还会让模型误以为这是公网检索。
      // 但用户在同一轮明确要求查最新资料/官方文档/开源实现时，仍允许联网预取。
      const scenario = intent.classify(payload.text);
      const localOnly = scenario.localCode && !scenario.web && !scenario.visual && !scenario.video && !scenario.audio;
      const localMedia = scenario.localCode && !scenario.web && (scenario.visual || scenario.video || scenario.audio);
      // 明确点名“深度研究”时必须直接走多子问题研究链；不能让普通网页预取先跑，
      // 否则会先花几分钟抓一堆泛化网页，再把 researchDone 置真，导致真正的 deep_research 被跳过。
      const explicitDeepInput = /\bdeep_research\b|深度研究|多源研究/i.test(payload.text);
      const wantResearch = !explicitDeepInput && (scenario.web || (!localOnly && !localMedia && (payload.useResearch || /联网搜索|联网查|网上搜|网络搜|在线搜|上网搜|天气|气温|下雨|降雨|金价|黄金|银价|白银|美元兑人民币|美元.*人民币|汇率/i.test(payload.text))));
      // 本地重排只在真正需要检索时启动，避免每次“你好”都加载 0.6B 重排模型。
      if (wantResearch && !s.rerankUrl && s.rerankModel && s.rerankAutoStart !== false) {
        try {
          const base = await ensureRerank();
          if (base) s.rerankUrl = base + '/rerank';
        } catch (e) {
          console.warn('[rerank]', e.message);
        }
      }
      if (wantResearch) {
        const ctxTokens = models.effectiveCtx(s, 16384);
        // 混合任务只把真正的网页检索部分交给检索器；不要把“扫描项目结构”整句当搜索词。
        const researchText = scenario.web ? intent.extractWebQuery(payload.text) : payload.text;
        // 日期/金价这类简单事实不跑多源网页搜索：日期用本机系统时间，金价直接走实时接口。
        // 这样既不会把无关网页塞进上下文，也不会让用户等几分钟才看到第一句回答。
        const quickFinance = /金价|黄金|银价|白银|xau|xag/i.test(payload.text);
        const quickExchange = !quickFinance && /美元兑人民币|美元.*人民币|usd.*cny|人民币兑美元/i.test(payload.text);
        const quickWeather = !quickFinance && !quickExchange && /天气|气温|下雨|降雨|温度|晴天|阴天/i.test(payload.text);
        const quickDate = !quickFinance && !quickExchange && !quickWeather && /日期|今天|几号|星期|时间|几点/i.test(payload.text);
        quickFact = quickFinance || quickExchange || quickWeather || quickDate;
        const r = quickFact
          ? await research.collect(researchText, {
            fetchText, settings: s, sources: [],
            maxPages: 1, pages: 1, budget: 4000, siteBlacklist: s.siteBlacklist,
            financeOnly: quickFinance || quickExchange || quickWeather,
          })
          : await research.collect(researchText, {
            fetchText, settings: s, sources: s.searchSources,
            maxPages: Math.max(1, Number(s.searchMaxPages) || 5),
            pages: Math.max(1, Number(s.searchPages) || 3),
            budget: Math.max(12000, ctxTokens * 2), siteBlacklist: s.siteBlacklist,
          });
        sources = r.items;
        researchResult = r;
        if (quickExchange) extra += '\n\n[汇率来源规则] 本轮汇率资料来自 Frankfurter（欧洲央行参考汇率），不是中国人民银行中间价或外汇交易中心报价；回答里不要写错机构名。';
        if (quickWeather) extra += '\n\n[天气来源规则] 本轮天气资料来自 Open-Meteo 实时接口；回答里不要写成中国气象局官方预报。';
        if (quickFact) researchDone = true;
        if (r.items.length) {
          researchDone = true;
          const sourceText = research.sourceBlock(r.items, {
            maxCharsPerItem: Number(s.researchSnippetChars) || 1200,
            maxBytes: Math.max(5000, Math.round(models.effectiveCtx(s, 16384) * 0.85)),
          });
          extra += '\n\n[联网检索资料]\n' + sourceText + '\n\n这些资料已经由系统检索完成，直接基于上面的资料作答，不要再调用 search_web 或 deep_research；回答时用 [1] [2] 标注对应的资料编号；资料没写的内容不要编造。';
        } else if (quickDate) {
          researchDone = true;
          extra += '\n\n[日期规则]\n日期问题直接使用上面的[系统时间]，不要再去搜索网页，也不要编制农历/节日信息（除非资料里明确写了）。';
        } else if (quickWeather) {
          researchDone = true;
          extra += '\n\n[天气规则]\n本轮天气接口没有返回可用城市数据。请直接说明“没有解析到具体城市或天气接口暂时不可用”，不要编造气温和降水。';
        } else if (quickFinance || quickExchange) {
          researchDone = true;
          extra += '\n\n[行情规则]\n实时行情接口本轮没有返回可用数据。请直接说明“实时行情接口暂时没有返回数据”，日期仍以[系统时间]为准；不要用旧网页价格充数，也不要编造价格。';
        } else {
          extra += '\n\n[联网检索]\n本轮没有抓到可用资料。请直接说明“没有检索到可用结果”，不要编造来源。';
        }
        if (win) win.webContents.send('chat:event', { id, type: 'research', items: r.items, health: r.ledger.sources, issues: r.issues });
      }
      let kbHits = [];
      if (payload.useKb && s.useKb) {
        const hits = kb.search(payload.text, embedBase(), 4);
        kbHits = hits;
        if (hits.length) {
          extra += '\n\n[本地知识库]\n' + hits.map((h, i) => `[K${i + 1}] ${h.doc.title}${h.doc.source ? '（' + h.doc.source + '）' : ''}\n${h.text}`).join('\n\n')
            + '\n\n回答时用 [K1] [K2] 标注对应的知识库资料；知识库没有写到的内容不要编造。';
        }
      }
      const ctrl = new AbortController();
      aborts.set(id, ctrl);
      // 用户明确点名 deep_research/深度研究时，直接走研究子智能体链，不再让主模型自行选工具：
      // 小模型在“研究”这种长任务上容易误选 run_command/read_file，反复失败后正文为空。
      const explicitDeep = !researchDone && explicitDeepInput;
      if (explicitDeep && !s.rerankUrl && s.rerankModel && s.rerankAutoStart !== false) {
        try {
          const base = await ensureRerank();
          if (base) s.rerankUrl = base + '/rerank';
        } catch (e) {
          console.warn('[rerank]', e.message);
        }
      }
      let directResearch = null;
      if (explicitDeep) {
        if (win) win.webContents.send('chat:event', {
          id, type: 'tool', tool: { id: 'deep_research', name: 'deep_research', result: null, label: '启动研究链' },
        });
        try {
          directResearch = await deepResearch.run(
            {
              question: payload.text.replace(/\bdeep_research\b/ig, '').trim() || payload.text,
              // 研究深度/来源数完全取用户设置，不在代码里写死 3 个子问题、6 条来源。
              depth: Number(s.deepResearchDepth) > 0 ? Number(s.deepResearchDepth) : undefined,
              max_sources: Number(s.deepResearchSources) > 0 ? Number(s.deepResearchSources) : undefined,
            },
            {
              base,
              settings: s,
              signal: ctrl.signal,
              fetchText,
              complete: async (b, messages, overrides, sig) => {
                const rr = await agent.streamChat({
                  base: b,
                  messages,
                  settings: Object.assign({}, s, overrides || {}),
                  signal: sig || ctrl.signal,
                  tools: null,
                  onThinking: (t) => win && win.webContents.send('chat:event', { id, type: 'thinking', text: t }),
                });
                return rr.text || '';
              },
            },
          );
          if (directResearch) {
            sources = Array.isArray(directResearch.sources) ? directResearch.sources : [];
            directLocalSources = Array.isArray(directResearch.localSources) ? directResearch.localSources : [];
            if (directResearch.ledger) researchResult = { ledger: directResearch.ledger, items: sources, localSources: directLocalSources };
          }
          if (win) win.webContents.send('chat:event', {
            id, type: 'tool', tool: {
              id: 'deep_research', name: 'deep_research',
              result: { ok: !!directResearch.ok, output: String(directResearch.output || '').slice(0, 1600) },
              label: '研究链完成',
            },
          });
        } catch (e) {
          directResearch = { ok: false, output: '研究链启动失败：' + (e.message || e) };
          if (win) win.webContents.send('chat:event', {
            id, type: 'tool', tool: { id: 'deep_research', name: 'deep_research', result: { ok: false, output: directResearch.output }, label: '研究链失败' },
          });
        }
      }
      let userContent = payload.text;
      if (payload.attachments && payload.attachments.length) {
        const parts = [];
        if (payload.text) parts.push({ type: 'text', text: payload.text });
        for (const a of payload.attachments) {
          if (a.type === 'image') {
            const url = auxModel.normalizeImage(a.data);
            // 视觉读取按「专用视觉模型 → 主模型 mmproj → 辅助多模态」的顺序动态路由。
            // visionEngine 显式指定时优先；未指定时兼容旧的 mediaEngine。
            const rawEngine = String(s.visionEngine || 'auto');
            const engine = rawEngine !== 'auto' ? rawEngine : String(s.mediaEngine || 'auto');
            const dedicated = !!String(s.visionModel || '').trim() && (engine === 'auto' || engine === 'vision');
            const useMain = !!s.mmproj && (engine === 'main' || (engine === 'auto' && !dedicated));
            const useAux = !!s.auxModel && !dedicated && !useMain && (engine === 'aux' || engine === 'auto' || engine === 'vision' || (engine === 'main' && !s.mmproj));
            if (dedicated) {
              try {
                const desc = await auxModel.describeImage(url, s, undefined, 'vision');
                parts.push({ type: 'text', text: '[图片内容（由专用视觉模型识别）]\n' + desc });
              } catch (e) {
                parts.push({ type: 'text', text: '[图片识别失败]\n' + (e.message || e) + '\n不要编造图片内容。' });
              }
            } else if (useAux) {
              try {
                const desc = await auxModel.describeImage(url, s, undefined, 'media');
                parts.push({ type: 'text', text: '[图片内容（由本地辅助多模态模型识别）]\n' + desc });
              } catch (e) {
                parts.push({ type: 'text', text: '[图片识别失败]\n' + (e.message || e) + '\n不要编造图片内容。' });
              }
            } else {
              parts.push({ type: 'image_url', image_url: { url } });
            }
          } else if (a.type === 'audio') {
            const engine = String(s.asrEngine || 'auto');
            const dedicated = !!String(s.asrModel || '').trim() && (engine === 'auto' || engine === 'asr');
            if (dedicated || s.auxModel) {
              try {
                const text = await auxModel.transcribeAudio(a.data, s, a.mime, dedicated ? 'asr' : 'media');
                parts.push({ type: 'text', text: '[语音转写（由本地' + (dedicated ? '专用语音模型' : '辅助多模态模型') + '识别）]\n' + text });
              } catch (e) {
                parts.push({ type: 'text', text: '[语音转写失败]\n' + (e.message || e) + '\n不要编造语音内容。' });
              }
            } else {
              parts.push({ type: 'input_audio', input_audio: { data: String(a.data).replace(/^data:[^,]*,/, ''), format: (a.mime || 'audio/wav').split('/')[1] || 'wav' } });
            }
          }
        }
        userContent = parts;
      }
      const toolLog = [];
      const opts = {
        base,
        settings: s,
        history: researchDone ? [] : (payload.history || []),
        userText: payload.text,
        userContent,
        workspace: store.workspace(),
        agentMode: payload.agentMode !== false,
        outsideWriteApproved,
        confirmOutsideWrite: async (target) => {
          if (!win) return 'no';
          const r = await dialog.showMessageBox(win, {
            type: 'warning',
            title: '工作区外写入',
            message: '模型要写入工作区外的文件：',
            detail: target + '\n\n只允许这一次，还是本会话都允许？',
            buttons: ['仅此次', '本会话', '拒绝'],
            defaultId: 0,
            cancelId: 2,
            noLink: true,
          });
          return r.response === 0 ? 'once' : r.response === 1 ? 'session' : 'no';
        },
        fetchText,
        signal: ctrl.signal,
        context: extra,
        researchDone,
        onDelta: (full, delta) => win && win.webContents.send('chat:event', { id, type: 'delta', text: full, delta }),
        onThinking: (t) => win && win.webContents.send('chat:event', { id, type: 'thinking', text: t }),
        onTool: (t) => {
          const i = t && t.id ? toolLog.findIndex(x => x && x.id === t.id) : -1;
          if (i >= 0) toolLog[i] = t; else toolLog.push(t);
          if (win) win.webContents.send('chat:event', { id, type: 'tool', tool: t });
        },
      };
      // 简单事实查询已经由主流程拿到资料，直接做一次无工具回答，避免模型在工具/长历史里绕圈。
      // 复杂任务（写文件、跨文件改代码、图片/视频、明确联网研究等）仍交给完整智能体。
      const localTaskNow = scenario.localCode || scenario.visual || scenario.video || scenario.audio;
      const simpleResearch = quickFact || (!localTaskNow && researchDone && (payload.text.length < 40 || /日期|时间|几点|金价|黄金|银价|价格|天气|汇率|股价|新闻|热搜|行情/i.test(payload.text)));
      let r;
      if (directResearch) {
        r = { answer: directResearch.output || '', tools: [] };
      } else if (simpleResearch) {
        const directSystem = (s.systemPrompt || '')
          + '\n\n' + extra
          + '\n\n【回答要求】只回答用户这次的问题，先给结论；日期以[系统时间]为准，价格/资料以[联网检索资料]为准；不要自我介绍，不要调用工具，不要复述资料全文。每个事实后面用 [1] [2] 标注来源编号；来源机构名必须与资料标题/正文一致，不能把 Frankfurter 写成中国人民银行，也不能编造机构。';
        const directSettings = Object.assign({}, s, {
          temperature: 0.2, topP: 0.9, thinkingMode: 'off', thinkingBudgetPreset: 'off',
          maxTokens: Math.max(1024, Number(s.minAnswerTokens) || 768),
        });
        const rr = await agent.streamChat({
          base, messages: [{ role: 'system', content: directSystem }, { role: 'user', content: payload.text }],
          settings: directSettings, signal: ctrl.signal, tools: null,
          onDelta: (full, delta) => win && win.webContents.send('chat:event', { id, type: 'delta', text: full, delta }),
          onThinking: (t) => win && win.webContents.send('chat:event', { id, type: 'thinking', text: t }),
        });
        r = { answer: rr.text || '', tools: [], usage: rr.usage };
      } else {
        r = await agent.runTurn(opts);
      }
      // 智能体内部调用 deep_research / search_web 时也要把真实来源带到 UI；已有预取来源时保持原编号。
      if (!sources.length && Array.isArray(r.sources) && r.sources.length) sources = r.sources;
      r.answer = plainMath(r.answer);
      r.toolList = toolLog;
      // 如果模型没有按提示写来源编号，直接把真实来源清单附在答案末尾，避免 UI 显示“引用需复核”。
      if (r.answer && sources.length && !/[\[【]\d+[\]】]/.test(r.answer)) {
        r.answer += '\n\n来源：\n' + sources.slice(0, 5).map((it, i) => `[${i + 1}] ${it.title || it.url}${it.url ? ' - ' + it.url : ''}`).join('\n');
      }
      const localSources = Array.isArray(r.localSources) && r.localSources.length
        ? r.localSources
        : (directLocalSources.length
          ? directLocalSources
          : (researchResult && Array.isArray(researchResult.localSources) ? researchResult.localSources : []));
      const validation = research.validateAnswer(r.answer, sources, researchResult && researchResult.ledger, localSources);
      if (researchResult) {
        research.appendLedger(path.join(dataDir(), 'ledger'), {
          ts: new Date().toISOString(), sessionId: payload.sessionId || '', query: payload.text || '',
          sources: researchResult.ledger.sources, items: researchResult.ledger.items,
          cited: validation.cited, validation, answer: String(r.answer || '').slice(0, 2000),
        });
      }
      if (win) win.webContents.send('chat:event', {
        id, type: 'done', text: r.answer, sources, localSources, validation,
        ledger: researchResult ? researchResult.ledger : null, usage: r.usage, tools: r.toolList,
        memory: r.memory || null,
        kb: kbRefs(kbHits),
      });
      try {
        fs.writeFileSync(path.join(dataDir(), 'last-turn.json'), JSON.stringify({
          ts: new Date().toISOString(), text: payload.text, agentMode: payload.agentMode,
          answer: r.answer, tools: r.toolList,
        }, null, 2));
      } catch (_) {}
      return { id, text: r.answer, sources, validation, kb: kbRefs(kbHits), tools: r.toolList, memory: r.memory || null };
    } catch (err) {
      const msg = err.name === 'AbortError' ? '已停止生成' : err.message;
      if (win) win.webContents.send('chat:event', { id, type: 'error', error: msg });
      return { id, error: msg };
    } finally { aborts.delete(id); }
  });

  ipcMain.on('chat:abort', (e, id) => {
    const c = aborts.get(id);
    if (c) c.abort();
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

  ipcMain.handle('kb:list', () => ({ docs: kb.loadDocs(), stats: kb.stats() }));
  ipcMain.handle('kb:addText', async (e, { title, text }) => {
    try { return { ok: true, doc: await kb.addDoc({ title, text, base: embedBase() }) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('kb:addFile', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '资料', extensions: ['txt', 'md', 'json', 'js', 'ts', 'java', 'py', 'html', 'csv', 'log', 'xml', 'yml', 'yaml'] }],
    });
    if (r.canceled) return { ok: false, canceled: true };
    const added = [];
    const failed = [];
    for (const p of r.filePaths) {
      try {
        const text = fs.readFileSync(p, 'utf8');
        if (!text.trim()) { failed.push(path.basename(p) + '：空文件'); continue; }
        added.push(await kb.addDoc({ title: path.basename(p), text, source: p, base: embedBase() }));
      } catch (err) { failed.push(path.basename(p) + '：' + err.message); }
    }
    return { ok: added.length > 0, added: added.length, failed, docs: added };
  });
  ipcMain.handle('kb:read', (e, id) => kb.readDoc(id));
  ipcMain.handle('kb:openDir', async () => {
    const err = await shell.openPath(kb.kbDir());
    return err ? { ok: false, error: err } : { ok: true, path: kb.kbDir() };
  });
  ipcMain.handle('kb:clear', () => ({ ok: true, removed: kb.clearAll() }));
  ipcMain.handle('kb:remove', (e, id) => { kb.removeDoc(id); return true; });
  ipcMain.handle('kb:search', (e, q) => kb.search(q, embedBase(), 5));

  ipcMain.handle('workspace:tree', (e, rel) => {
    try { return { ok: true, ...store.tree(null, rel || '.', 4, store.getSettings().listCap) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:read', (e, rel) => {
    try { return { ok: true, text: store.readFile(rel) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:write', (e, { rel, text }) => {
    try { return { ok: true, path: store.writeFile(rel, text) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:delete', (e, rel) => {
    try { return { ok: true, path: store.deletePath(rel) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:set', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    if (r.canceled) return { ok: false };
    try { return { ok: true, root: store.setWorkspace(r.filePaths[0]) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });

  ipcMain.handle('run:js', async (e, { code, cwd }) => runner.runJs(code, cwd || store.workspace()));
  ipcMain.handle('run:command', async (e, { cmd, cwd }) => runner.runCommand(cmd, cwd || store.workspace()));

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
      if (String(st.asrModel || '').trim() || String(st.auxModel || '').trim()) {
        try {
          const text = await auxModel.transcribeAudio(raw, st, mime || 'audio/wav', String(st.asrModel || '').trim() ? 'asr' : 'media');
          if (text && text.trim()) return { ok: true, text: text.trim(), engine: String(st.asrModel || '').trim() ? '专用语音模型' : '辅助多模态模型' };
        } catch (e) { /* 专用模型不可用时继续走 Windows 离线识别 */ }
      }
      const dir = path.join(dataDir(), 'voice');
      fs.mkdirSync(dir, { recursive: true });
      const stamp = Date.now();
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

  ipcMain.handle('app:openPath', (e, p) => { shell.openPath(p); return true; });
  ipcMain.handle('app:reveal', (e, p) => { try { shell.showItemInFolder(p); } catch (_) {} return true; });
  ipcMain.handle('app:openExternal', (e, u) => { shell.openExternal(u); return true; });
  ipcMain.handle('browser:stats', () => ({ rules: adblock.count, blocked: adblock.blocked }));
  ipcMain.handle('clipboard:read', () => clipboard.readText());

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
          const m = chatSvc && chatSvc.info().model ? path.basename(chatSvc.info().model) : 'local';
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ object: 'list', data: [{ id: m, object: 'model', owned_by: 'AI码匠', created: Math.floor((chatSvc && chatSvc.startedAt || Date.now()) / 1000) }] })); return;
        }
        if (req.url === '/v1/chat/completions' && req.method === 'POST') {
          let raw = '';
          for await (const chunk of req) { raw += chunk; if (raw.length > 2 * 1024 * 1024) throw new Error('请求体超过 2MB'); }
          let body = {};
          try { body = JSON.parse(raw || '{}'); } catch (_) { throw new Error('请求体不是合法 JSON'); }
          if (!body.messages || !Array.isArray(body.messages)) throw new Error('缺少 messages');
          const st = store.getSettings();
          const remote = st.provider === 'remote' && !!st.remoteBase;
          let base = remote ? st.remoteBase.replace(/\/+$/, '') : chatBase();
          if (!base) base = await ensureChat();
          if (!base) throw new Error('模型没有加载');
          const upstream = Object.assign({}, body, {
            model: remote && st.remoteModel ? st.remoteModel : 'local',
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
          const headers = { 'Content-Type': 'application/json' };
          if (remote && st.remoteKey) headers.Authorization = 'Bearer ' + String(st.remoteKey).trim();
          const chatUrl = /\/chat\/completions$/i.test(base) ? base : (/\/v1$/i.test(base) ? base + '/chat/completions' : base + '/v1/chat/completions');
          const r = await fetch(chatUrl, {
            method: 'POST', headers, body: JSON.stringify(upstream),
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

app.whenReady().then(() => {
  store.init(app);
  resources.configure(store.getSettings());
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
  mcp.stopAll();
  if (localApiServer) localApiServer.close();
});
