'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let DATA = '';
let SESS = '';
let KB = '';
let WS = '';

function init(app) {
  DATA = path.join(app.getPath('appData'), 'AICoder');
  SESS = path.join(DATA, 'sessions');
  KB = path.join(DATA, 'knowledge');
  WS = path.join(DATA, 'workspace');
  for (const d of [DATA, SESS, path.join(SESS, 'trash'), KB, WS]) {
    fs.mkdirSync(d, { recursive: true });
  }
}

function dirs() {
  return { data: DATA, sessions: SESS, kb: KB, workspace: WS };
}

const DEFAULT_SYSTEM = [
  '你是「AI 码匠」，一个运行在用户电脑本地的编程与办公助手。',
  '回答用简体中文，先给结论，再给必要步骤。写代码时给出完整可运行代码，说明改哪个文件。',
  '不确定的事实要说明不确定；涉及联网资料时用 [1] [2] 这样的真实编号标注来源。',
  '不要把「[编号]」「来源」等占位符原样写进答案。',
  '你可以读写用户工作区文件、运行代码、检索网页。需要操作文件时，先说明你要做什么。',
].join('\n');

const DEFAULT_BLACKLIST = [
  '360doc.com', 'docin.com', 'doc88.com', 'baijiahao.baidu.com',
  'toutiao.com', 'so.com/link', 'sogou.com/link',
];

const DEFAULTS = {
  version: 1,
  modelDirs: [],
  chatModel: '',
  mmproj: '',
  embeddingModel: '',
  ctx: 16384,
  gpuLayers: -1,
  threads: 0,
  batch: 0,
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  repeatPenalty: 1.05,
  maxTokens: 0,
  toolPackUrl: '',
  modelScanDepth: 12,
  modelScanLimit: 2000,
  toolOutputCap: 24000,
  downloadCapMb: 0,
  writeCapMb: 2,
  listCap: 300,
  allowCodeExec: false,
  codeTimeoutSec: 120,
  apkProjectDir: '',
  apkTask: 'assembleDebug',
  apkBuildTimeoutSec: 1800,
  imageApiUrl: '',
  imageApiKey: '',
  imageApiModel: '',
  promptReserve: 1800,
  contextFill: 0.9,
  systemPrompt: DEFAULT_SYSTEM,
  searchEngine: 'bing',
  searchSources: ['bing', 'so', 'ddg', 'hn', 'stackoverflow', 'github'],
  searchPages: 2,
  searchRss: true,
  siteBlacklist: DEFAULT_BLACKLIST,
  githubToken: '',
  proxy: '',
  adblock: true,
  useKb: true,
  autoStart: false,
  workspace: '',
  port: 18080,
  remoteBase: '',
  remoteKey: '',
  remoteModel: '',
  provider: 'local',
  tts: false,
  localApi: false,
  apiPort: 11434,
  apiHost: '0.0.0.0',
  apiToken: '',
  theme: 'dark',
  showThinking: true,
  deepThinking: false,
  agentSteps: 8,
  backupWorkspace: false,
};

function settingsPath() { return path.join(DATA, 'settings.json'); }

function readJson(file, fallback) {
  try {
    const s = fs.readFileSync(file, 'utf8');
    if (!s.trim()) return fallback;
    return JSON.parse(s);
  } catch (_) {
    return fallback;
  }
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function getSettings() {
  const s = readJson(settingsPath(), {});
  return Object.assign({}, DEFAULTS, s);
}

function saveSettings(patch) {
  const cur = getSettings();
  const next = Object.assign({}, cur, patch || {});
  writeJson(settingsPath(), next);
  return next;
}

function newId(prefix) {
  return (prefix || 's') + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

function titleOf(messages) {
  const arr = Array.isArray(messages) ? messages : [];
  for (const m of arr) {
    if (m && m.role === 'user') {
      let t = String(m.text || m.content || '').replace(/\s+/g, ' ').trim();
      if (t.startsWith('vid ')) t = '🎬 ' + t.slice(4);
      if (t.length > 20) t = t.slice(0, 20) + '…';
      if (t) return t;
    }
  }
  return '新对话';
}

function indexFile() { return path.join(SESS, 'index.json'); }

function readIndex() {
  const o = readJson(indexFile(), null);
  if (o && Array.isArray(o.items)) return o;
  return { items: [], cur: '' };
}

function writeIndex(o) { writeJson(indexFile(), o); }

function sessionFile(id) { return path.join(SESS, id + '.json'); }

function listSessions() {
  const idx = readIndex();
  const items = idx.items.filter(it => fs.existsSync(sessionFile(it.id)));
  return { items, cur: idx.cur };
}

function getSession(id) {
  if (!id) return [];
  return readJson(sessionFile(id), []);
}

function saveSession(id, messages, title) {
  if (!id) id = newId();
  writeJson(sessionFile(id), messages || []);
  const idx = readIndex();
  const it = idx.items.find(x => x.id === id);
  const locked = !!(it && it.lockedTitle);
  const lockedTitle = locked ? it.title : '';
  const entry = {
    id,
    title: title || titleOf(messages),
    ts: Date.now(),
    count: (messages || []).length,
  };
  if (it) Object.assign(it, entry);
  else idx.items.unshift(entry);
  if (locked) it.title = lockedTitle || entry.title;
  idx.items.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  idx.cur = id;
  writeIndex(idx);
  return { id, entry: idx.items.find(x => x.id === id) || entry };
}

function renameSession(id, title) {
  const clean = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!clean) throw new Error('标题不能为空');
  const idx = readIndex();
  const it = idx.items.find(x => x.id === id);
  if (!it) throw new Error('会话不存在');
  it.title = clean;
  it.lockedTitle = true;
  it.ts = it.ts || Date.now();
  writeIndex(idx);
  return { id, title: clean };
}

function exportSession(id, file) {
  const messages = getSession(id);
  if (!messages.length && !fs.existsSync(sessionFile(id))) throw new Error('会话不存在');
  const idx = readIndex();
  const entry = idx.items.find(x => x.id === id) || {};
  const payload = {
    app: 'AI码匠 PC', type: 'session', version: 1, exportedAt: new Date().toISOString(),
    session: { id, title: entry.title || titleOf(messages), messages },
  };
  writeJson(file, payload);
  return { ok: true, path: file, count: messages.length };
}

function setCurrent(id) {
  const idx = readIndex();
  idx.cur = id;
  writeIndex(idx);
  return idx;
}

function removeSession(id) {
  const f = sessionFile(id);
  if (fs.existsSync(f)) {
    const dest = path.join(SESS, 'trash', id + '-' + Date.now() + '.json');
    fs.copyFileSync(f, dest);
    fs.unlinkSync(f);
  }
  const idx = readIndex();
  idx.items = idx.items.filter(x => x.id !== id);
  if (idx.cur === id) idx.cur = idx.items[0] ? idx.items[0].id : '';
  writeIndex(idx);
  return idx;
}

function restoreSession(fileName) {
  const src = path.join(SESS, 'trash', fileName);
  if (!fs.existsSync(src)) throw new Error('回收站文件不存在');
  const id = fileName.replace(/-[0-9]+\.json$/, '');
  const dest = sessionFile(id);
  fs.copyFileSync(src, dest);
  const messages = readJson(dest, []);
  saveSession(id, messages, titleOf(messages));
  return { id, messages };
}

function trashFile(fileName) {
  const name = path.basename(String(fileName || ''));
  if (!name || name !== fileName || !/^[A-Za-z0-9_-]+\.json$/.test(name)) {
    throw new Error('非法的回收站文件名');
  }
  const f = path.join(SESS, 'trash', name);
  if (!fs.existsSync(f)) throw new Error('回收站文件不存在');
  return f;
}

function purgeTrash(fileName) {
  const f = trashFile(fileName);
  fs.unlinkSync(f);
  return { ok: true, file: fileName };
}

function purgeAllTrash() {
  const dir = path.join(SESS, 'trash');
  let count = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
      fs.unlinkSync(path.join(dir, name));
      count++;
    }
  } catch (_) {}
  return { ok: true, count };
}

function listTrash() {
  const dir = path.join(SESS, 'trash');
  try {
    return fs.readdirSync(dir)
      .filter(name => /^[A-Za-z0-9_-]+\.json$/.test(name))
      .map(name => {
        const file = path.join(dir, name);
        const messages = readJson(file, []);
        let ts = 0;
        try { ts = fs.statSync(file).mtimeMs; } catch (_) {}
        return { file: name, title: titleOf(messages), count: messages.length, ts };
      })
      .sort((a, b) => b.ts - a.ts);
  } catch (_) { return []; }
}

function safeJoin(root, rel) {
  const p = path.resolve(root, rel || '.');
  const r = path.resolve(root);
  if (p !== r && !p.startsWith(r + path.sep)) throw new Error('路径越界：' + rel);
  return p;
}

function workspace() {
  const s = getSettings();
  return s.workspace && fs.existsSync(s.workspace) ? s.workspace : WS;
}

function setWorkspace(p) {
  if (!p || !fs.existsSync(p)) throw new Error('工作区不存在');
  saveSettings({ workspace: p });
  return p;
}

function tree(root, rel, depth) {
  root = root || workspace();
  const base = safeJoin(root, rel || '.');
  const max = depth == null ? 4 : depth;
  function walk(dir, level) {
    if (level < 0) return [];
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return []; }
    ents.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    const out = [];
    for (const e of ents) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      let size = 0;
      try { size = e.isFile() ? fs.statSync(full).size : 0; } catch (_) {}
      const item = { name: e.name, path: path.relative(root, full).replace(/\\/g, '/'), dir: e.isDirectory(), size };
      if (e.isDirectory()) item.children = walk(full, level - 1);
      out.push(item);
      if (out.length > 500) break;
    }
    return out;
  }
  return { root, items: walk(base, max) };
}

function readFile(rel, root) {
  const p = safeJoin(root || workspace(), rel);
  const st = fs.statSync(p);
  if (st.size > 32 * 1024 * 1024) throw new Error('文件超过 32MB，已拒绝直接读取');
  return fs.readFileSync(p, 'utf8');
}

function writeFile(rel, text, root) {
  const p = safeJoin(root || workspace(), rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text, 'utf8');
  return p;
}

function deletePath(rel, root) {
  const p = safeJoin(root || workspace(), rel);
  fs.rmSync(p, { recursive: true, force: true });
  return p;
}

module.exports = {
  init, dirs, DEFAULTS, DEFAULT_SYSTEM, DEFAULT_BLACKLIST, getSettings, saveSettings,
  newId, titleOf, listSessions, getSession, saveSession, setCurrent, removeSession, restoreSession,
  renameSession, exportSession, purgeTrash, purgeAllTrash, listTrash,
  workspace, setWorkspace, tree, readFile, writeFile, deletePath, safeJoin,
  readJson, writeJson,
};
