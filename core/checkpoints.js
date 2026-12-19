'use strict';

// 影子检查点：每次工具真正改文件前，先把原内容存一份；一个工具调用结束后合成一个检查点。
// 作用是“整任务可回滚”：改坏多个文件时，不用逐个找 .bak，直接恢复到某个检查点。
// 不依赖 git，也不往用户仓库里写任何东西；数据放在应用数据目录的 checkpoints 下。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let root = '';
let active = null;       // 当前事务：{ dir, files: Map<abs, {existed, stored}> }
let onChange = null;

function configure(dir, hooks) {
  root = String(dir || '');
  if (hooks && typeof hooks.onChange === 'function') onChange = hooks.onChange;
}

function workRoot() {
  return root || path.join(require('os').tmpdir(), 'aicoder-checkpoints');
}

// 工作区键必须归一化：设置里可能写成 D:/a/b，工具上下文里是 D:\a\b，
// 不归一就会同一目录算出两个键，写进去的快照在面板里永远看不到。
function normWorkspace(workspace) {
  const s = String(workspace || '');
  if (!s) return 'default';
  try {
    let p = path.resolve(s);
    if (process.platform === 'win32') p = p.toLowerCase();
    return p;
  } catch (_) {
    return s;
  }
}

function keyFor(workspace) {
  return crypto.createHash('sha1').update(normWorkspace(workspace)).digest('hex').slice(0, 16);
}

function dirFor(workspace) {
  return path.join(workRoot(), keyFor(workspace));
}

// 旧版本按原始字符串算目录键，工作区写成 D:/a 和 D:\a 会落到两个目录。
// 这里把所有历史写法都算成候选目录，保证升级前拍的快照还能列出和回滚。
function legacyDirsFor(workspace) {
  const raw = String(workspace || 'default');
  const forms = [raw, raw.replace(/\//g, '\\'), raw.replace(/\\/g, '/')];
  const dirs = [];
  for (const f of forms) {
    const key = crypto.createHash('sha1').update(f).digest('hex').slice(0, 16);
    const dir = path.join(workRoot(), key);
    if (dirs.indexOf(dir) === -1) dirs.push(dir);
  }
  return dirs;
}

function dirsFor(workspace) {
  const main = dirFor(workspace);
  const out = [main];
  const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  for (const d of legacyDirsFor(workspace)) {
    if (out.some(x => norm(x) === norm(d))) continue;
    out.push(d);
  }
  return out;
}

function begin(meta) {
  if (active) return active;
  const info = meta || {};
  const id = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + crypto.randomBytes(3).toString('hex');
  const dir = path.join(dirFor(info.workspace), id);
  active = {
    id,
    dir,
    workspace: String(info.workspace || ''),
    tool: String(info.tool || ''),
    at: new Date().toISOString(),
    files: new Map(),
  };
  return active;
}

// store.writeFile 每次真正写盘前调用；同一路径在一个事务里只记一次原始内容
function noteBeforeWrite(absPath) {
  if (!active) return;
  const abs = path.resolve(String(absPath || ''));
  if (active.files.has(abs)) return;
  try {
    const st = fs.statSync(abs);
    const buf = fs.readFileSync(abs);
    const slot = path.join(active.dir, 'blobs', crypto.createHash('sha1').update(abs).digest('hex').slice(0, 16));
    fs.mkdirSync(path.dirname(slot), { recursive: true });
    fs.writeFileSync(slot, buf);
    active.files.set(abs, { existed: true, stored: slot, size: st.size });
  } catch (_) {
    // 原来不存在：回滚时应当删除
    active.files.set(abs, { existed: false, stored: '', size: 0 });
  }
}

function commit() {
  if (!active) return null;
  const tx = active;
  active = null;
  if (!tx.files.size) {
    try { fs.rmSync(tx.dir, { recursive: true, force: true }); } catch (_) {}
    return null;
  }
  const files = [];
  for (const [abs, info] of tx.files) {
    let rel = abs;
    if (tx.workspace) {
      const r = path.relative(tx.workspace, abs);
      if (r && !r.startsWith('..') && !path.isAbsolute(r)) rel = r.replace(/\\/g, '/');
    }
    files.push({ path: rel, abs, existed: info.existed, stored: info.stored ? path.basename(info.stored) : '', size: info.size });
  }
  const manifest = { id: tx.id, at: tx.at, tool: tx.tool, workspace: tx.workspace, files };
  try {
    // 只新建文件时没有任何 blob，目录还不存在；这里必须自己建，否则清单写不进去，回滚会找不到快照。
    fs.mkdirSync(tx.dir, { recursive: true });
    fs.writeFileSync(path.join(tx.dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  } catch (_) {}
  if (onChange) { try { onChange(manifest); } catch (_) {} }
  return manifest;
}

function abort() {
  if (!active) return;
  const tx = active;
  active = null;
  try { fs.rmSync(tx.dir, { recursive: true, force: true }); } catch (_) {}
}

function list(workspace, limit) {
  const out = [];
  const seen = new Set();
  for (const dir of dirsFor(workspace)) {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of ents) {
      if (!e.isDirectory()) continue;
      if (seen.has(e.name)) continue;
      try {
        const m = JSON.parse(fs.readFileSync(path.join(dir, e.name, 'manifest.json'), 'utf8'));
        seen.add(e.name);
        out.push({ id: m.id, at: m.at, tool: m.tool, fileCount: (m.files || []).length, files: (m.files || []).map(f => f.path) });
      } catch (_) {}
    }
  }
  out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return limit > 0 ? out.slice(0, limit) : out;
}

// 恢复某个检查点。恢复前先给当前状态再拍一个检查点，避免“回滚本身不可逆”。
function restore(workspace, id) {
  let dir = path.join(dirFor(workspace), String(id || ''));
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) {
    for (const alt of legacyDirsFor(workspace)) {
      const p = path.join(alt, String(id || ''));
      if (fs.existsSync(path.join(p, 'manifest.json'))) { dir = p; break; }
    }
  }
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  begin({ workspace, tool: '回滚前快照' });
  const restored = [];
  const failed = [];
  for (const f of manifest.files || []) {
    try {
      if (f.existed) {
        const stored = path.join(dir, 'blobs', f.stored);
        if (!fs.existsSync(stored)) throw new Error('快照文件缺失');
        noteBeforeWrite(f.abs);
        fs.mkdirSync(path.dirname(f.abs), { recursive: true });
        fs.copyFileSync(stored, f.abs);
        restored.push(f.path);
      } else {
        noteBeforeWrite(f.abs);
        if (fs.existsSync(f.abs)) fs.unlinkSync(f.abs);
        restored.push(f.path + '（已删除新建文件）');
      }
    } catch (e) {
      failed.push(f.path + '：' + e.message);
    }
  }
  const backupManifest = commit();
  return { ok: failed.length === 0, restored, failed, backupId: backupManifest ? backupManifest.id : '' };
}

function prune(workspace, keep) {
  const dir = dirFor(workspace);
  const items = list(workspace);
  const limit = Math.max(1, Number(keep) || 50);
  const drop = items.slice(limit);
  for (const it of drop) {
    try { fs.rmSync(path.join(dir, it.id), { recursive: true, force: true }); } catch (_) {}
  }
  return drop.length;
}

module.exports = { configure, begin, noteBeforeWrite, commit, abort, list, restore, prune, dirFor };
