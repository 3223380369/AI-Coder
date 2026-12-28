'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const paths = require('./paths');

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

const { DEFAULTS, DEFAULT_SYSTEM, DEFAULT_BLACKLIST } = require('./settings-schema');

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
  const raw = readJson(settingsPath(), {});
  const s = Object.assign({}, raw);
  // 旧版本把 ctx/线程/GPU 层写成固定值。只在三项都仍是旧默认组合时迁移，避免覆盖用户主动调过的配置。
  if (Number(raw.version || 1) < 3) {
    const legacyPerf = Number(raw.threads) === 8 && Number(raw.ctx) === 16384 && Number(raw.gpuLayers) === 0;
    if (legacyPerf) {
      s.threads = 0;       // 0 = 由运行时按物理核数智能选择，不写死
      s.gpuLayers = -1;    // -1 = 有可用后端时全部 offload；纯 CPU 运行时会自动归零
      // ctx 保留旧默认 16384，避免升级后突然按模型原生上下文吃满内存；用户改为 0 时按模型/内存自动推荐。
    }
    s.version = 3;
    writeJson(settingsPath(), s);
  }
  // 0.3.12：旧默认 16384 是历史硬编码。只在用户没有改过超时/上下文（仍是旧默认组合）时
  // 迁移到 0=自动推荐；已经主动调过 ctx 的配置不动。
  if (Number(s.version || 1) < 4) {
    if (Number(s.ctx) === 16384 && Number(s.gpuLayers) === -1 && Number(s.threads) === 0) {
      s.ctx = 0;
    }
    s.version = 4;
    writeJson(settingsPath(), s);
  }
  const merged = Object.assign({}, DEFAULTS, s);
  // 旧字段 deepThinking 是布尔；新字段 thinkingMode 支持 auto/on/off。旧用户只在未显式写过新字段时迁移，
  // 避免覆盖后来主动选择的 auto/on/off。
  if (raw.thinkingMode === undefined) {
    merged.thinkingMode = raw.deepThinking === true ? 'on' : raw.deepThinking === false ? 'off' : 'auto';
  }
  if (raw.thinkingBudgetPreset === undefined) {
    merged.thinkingBudgetPreset = (raw.reasoningBudget !== undefined && Number(raw.reasoningBudget) !== -1) ? 'custom' : 'auto';
  }
  // 新增 CSDN、掘金两个站内接口通道。老配置的 searchSources 里没有这两个键，
  // 不迁移的话升级后这两条最稳的中文通道永远不启用。用独立标记只补一次，
  // 之后用户在设置里取消勾选就尊重用户选择。
  // 注意：必须把补好的列表一起写回文件，否则下次读到的还是旧列表（第一版就踩了这个坑）。
  if (!s.sourcesMigrated && Array.isArray(merged.searchSources) && merged.searchSources.length) {
    const list = merged.searchSources.slice();
    for (const k of ['csdn', 'juejin']) if (!list.includes(k)) list.push(k);
    merged.searchSources = list;
    s.searchSources = list;
    s.sourcesMigrated = 2;
    writeJson(settingsPath(), s);
  }
  return merged;
}

// 给界面用的纯副本：跨进程传递时不带任何引用，避免把内部对象（或调试用的代理）序列化失败。
function getSettingsPlain() {
  return JSON.parse(JSON.stringify(getSettings()));
}

function saveSettings(patch) {
  const cur = getSettings();
  const next = Object.assign({}, cur);
  // 只接受已知设置键：界面里拼错一个键名，不该把垃圾永久写进设置文件；
  // 以前保存过的键（历史迁移字段）仍然放行，避免把老配置丢掉。
  for (const k of Object.keys(patch || {})) {
    if (!(k in DEFAULTS) && !(k in cur)) continue;
    next[k] = patch[k];
  }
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

function fileCreatedMs(file) {
  try {
    const st = fs.statSync(file);
    return Math.floor(st.birthtimeMs || st.mtimeMs || 0);
  } catch (_) { return 0; }
}

function listSessions() {
  const idx = readIndex();
  const items = idx.items.filter(it => fs.existsSync(sessionFile(it.id))).map(it => {
    const ts = Number(it.ts) || 0;
    const created = Number(it.createdAt) || fileCreatedMs(sessionFile(it.id)) || ts;
    return Object.assign({}, it, { createdAt: created, updatedAt: Number(it.updatedAt) || ts || created });
  });
  return { items, cur: idx.cur };
}

function getSession(id) {
  if (!id) return [];
  return readJson(sessionFile(id), []);
}

function saveSession(id, messages, title) {
  if (!id) id = newId();
  const file = sessionFile(id);
  const arr = Array.isArray(messages) ? messages : [];
  const body = JSON.stringify(arr, null, 2);
  let oldBody = '';
  try { oldBody = fs.readFileSync(file, 'utf8'); } catch (_) { oldBody = ''; }
  const changed = oldBody !== body;
  if (changed) writeJson(file, arr);
  const idx = readIndex();
  const it = idx.items.find(x => x.id === id);
  const locked = !!(it && it.lockedTitle);
  const lockedTitle = locked ? it.title : '';
  const now = Date.now();
  const created = (it && Number(it.createdAt)) || (it && fileCreatedMs(file)) || (it && Number(it.ts)) || now;
  const updated = changed ? now : ((it && Number(it.updatedAt)) || (it && Number(it.ts)) || created);
  const entry = {
    id,
    title: title || titleOf(arr),
    ts: updated,
    createdAt: created,
    updatedAt: updated,
    count: arr.length,
  };
  if (it) Object.assign(it, entry);
  else idx.items.unshift(entry);
  if (locked) it.title = lockedTitle || entry.title;
  // 只有内容变化才改变排序；打开/重复保存不能把旧会话顶到最前。
  idx.items.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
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
  const win = process.platform === 'win32';
  const norm = (x) => win ? x.toLowerCase() : x;
  if (norm(p) !== norm(r) && !norm(p).startsWith(norm(r) + path.sep)) throw new Error('路径越界：' + rel);
  return p;
}

function workspace() {
  const s = getSettings();
  return paths.resolveWorkspace(s, DATA).effective;
}

function workspaceInfo() {
  return paths.resolveWorkspace(getSettings(), DATA);
}

function setWorkspace(p) {
  const target = paths.expand(p);
  if (!target || !fs.existsSync(target)) throw new Error('工作区不存在');
  saveSettings({ workspace: target });
  return target;
}

function tree(root, rel, depth, limit) {
  root = root || workspace();
  const base = safeJoin(root, rel || '.');
  const max = depth == null ? 4 : depth;
  const maxItems = Math.max(1, Number(limit) || getSettings().listCap || 300);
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
      if (out.length >= maxItems) break;
    }
    return out;
  }
  return { root, items: walk(base, max) };
}

function readFile(rel, root) {
  const p = safeJoin(root || workspace(), rel);
  const st = fs.statSync(p);
  const capMb = Number(getSettings().readCapMb);
  if (capMb > 0 && st.size > capMb * 1024 * 1024) throw new Error('文件超过 ' + capMb + 'MB，已拒绝直接读取');
  return fs.readFileSync(p, 'utf8');
}

function writeFile(rel, text, root) {
  const p = safeJoin(root || workspace(), rel);
  // 写盘前先给原内容留一份影子快照，供“检查点回滚”使用；没有活动事务时是空操作。
  try { require('./checkpoints').noteBeforeWrite(p); } catch (_) {}
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text, 'utf8');
  return p;
}

function writeFileAbs(abs, text) {
  const p = path.resolve(String(abs || '').trim());
  if (!p || !path.isAbsolute(p)) throw new Error('无效的绝对路径');
  try { require('./checkpoints').noteBeforeWrite(p); } catch (_) {}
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
  init, dirs, DEFAULTS, DEFAULT_SYSTEM, DEFAULT_BLACKLIST, getSettings, getSettingsPlain, saveSettings,
  newId, titleOf, listSessions, getSession, saveSession, setCurrent, removeSession, restoreSession,
  renameSession, exportSession, purgeTrash, purgeAllTrash, listTrash,
  workspace, workspaceInfo, setWorkspace, tree, readFile, writeFile, writeFileAbs, deletePath, safeJoin,
  readJson, writeJson,
};
