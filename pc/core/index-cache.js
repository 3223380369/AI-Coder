'use strict';

/**
 * 代码索引缓存：让大仓库只重扫发生变化的文件。
 *
 * 索引内容是按文件缓存的，指纹用“大小 + 修改时间”，两者都没变就直接复用上次结果。
 * 这里不做语法树解析，符号仍然靠语言规则抽取；缓存只解决“每次全量重扫”的开销。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const VERSION = 1;

function baseDir(override) {
  if (override) return override;
  const data = store.dirs().data;
  return data ? path.join(data, 'index-cache') : '';
}

function cacheDir(override) {
  const dir = baseDir(override);
  if (dir) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function wsKey(root) {
  return crypto.createHash('sha1').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 16);
}

function fileFor(root, override) {
  const dir = cacheDir(override);
  if (!dir) return '';
  return path.join(dir, wsKey(root) + '.json');
}

function load(root, opts) {
  const o = opts || {};
  const f = fileFor(root, o.cacheDir);
  if (!f) return { version: VERSION, files: {}, path: '', hit: false };
  try {
    const raw = fs.readFileSync(f, 'utf8');
    const obj = JSON.parse(raw);
    if (!obj || obj.version !== VERSION || !obj.files) return { version: VERSION, files: {}, path: f, hit: false };
    return { version: VERSION, files: obj.files, path: f, hit: true, at: obj.at || '' };
  } catch (_) {
    return { version: VERSION, files: {}, path: f, hit: false };
  }
}

function save(root, files, opts) {
  const o = opts || {};
  const f = fileFor(root, o.cacheDir);
  if (!f) return { ok: false, error: '数据目录未初始化，本次不写索引缓存', path: '' };
  const payload = { version: VERSION, root: path.resolve(root), at: new Date().toISOString(), files };
  try {
    const tmp = f + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmp, f);
    return { ok: true, path: f };
  } catch (e) {
    return { ok: false, error: e.message, path: f };
  }
}

// 指纹：大小 + 毫秒级修改时间。内容不变但被 touch 的情况会多扫一次，代价很小。
function fingerprint(st) {
  return String(st.size) + ':' + String(Math.floor(st.mtimeMs || 0));
}

function encodeEntry(f) {
  return {
    fp: f.fp,
    lang: f.lang,
    lines: f.lines,
    bytes: f.bytes,
    symbols: (f.symbols || []).map(s => ({ kind: s.kind, name: s.name, line: s.line, sig: String(s.sig || '').slice(0, 200) })),
    imports: (f.imports || []).map(i => ({ spec: i.spec, line: i.line })),
    // 全量保留标识符计数：引用频率直接决定符号排序，砍掉低频会让两次索引结果不一致。
    tokens: Array.from(f.tokens || []),
  };
}

function decodeEntry(e, abs) {
  return {
    abs,
    lang: e.lang,
    lines: e.lines,
    bytes: e.bytes,
    symbols: e.symbols || [],
    imports: e.imports || [],
    tokens: new Map(e.tokens || []),
    fp: e.fp,
  };
}

// 统计缓存能省多少
function stats(before, after) {
  const reused = [];
  const rescanned = [];
  for (const rel of Object.keys(after)) {
    if (before[rel] && before[rel].fp === after[rel].fp) reused.push(rel);
    else rescanned.push(rel);
  }
  return { reused: reused.length, rescanned: rescanned.length, removed: Object.keys(before).filter(k => !after[k]).length };
}

function pruneOld(days, opts) {
  const o = opts || {};
  const dir = cacheDir(o.cacheDir);
  if (!dir) return { ok: true, removed: 0 };
  const maxAge = Math.max(1, Number(days) || 30) * 24 * 3600 * 1000;
  let removed = 0;
  let ents = [];
  try { ents = fs.readdirSync(dir); } catch (_) { return { ok: true, removed: 0 }; }
  const now = Date.now();
  for (const name of ents) {
    if (!name.endsWith('.json')) continue;
    const full = path.join(dir, name);
    try {
      const st = fs.statSync(full);
      if (now - st.mtimeMs > maxAge) { fs.unlinkSync(full); removed++; }
    } catch (_) {}
  }
  return { ok: true, removed };
}

module.exports = { VERSION, cacheDir, wsKey, fileFor, load, save, fingerprint, encodeEntry, decodeEntry, stats, pruneOld };
