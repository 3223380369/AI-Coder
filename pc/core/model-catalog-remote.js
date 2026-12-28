'use strict';

// 远程模型目录：内置快照 + 远程 JSON + 本地缓存 + TTL + 失败回退。
// 只接收可验证的包：固定文件大小、SHA256、绝对下载 URL，不信任远程给的“已完成”状态。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { PACKS } = require('./model-catalog');

const CACHE_VERSION = 1;
const MAX_PACKS = 500;
const MAX_BYTES = 12 * 1024 * 1024;
const ID_RE = /^[a-z0-9][a-z0-9._-]{1,79}$/;
const SHA_RE = /^[a-f0-9]{64}$/;

function text(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max || 500);
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function cacheFile(cacheDir) {
  return path.join(String(cacheDir || ''), 'model-catalog-cache.json');
}

function readCache(cacheDir) {
  try {
    const raw = fs.readFileSync(cacheFile(cacheDir), 'utf8');
    const obj = JSON.parse(raw);
    if (!obj || obj.version !== CACHE_VERSION || !Array.isArray(obj.packs)) return null;
    return obj;
  } catch (_) { return null; }
}

function writeCache(cacheDir, data) {
  const dir = String(cacheDir || '');
  if (!dir) return '';
  const file = cacheFile(dir);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
    fs.renameSync(tmp, file);
    return file;
  } catch (_) { return ''; }
}

function normalizeFile(raw, packId, index) {
  if (!raw || typeof raw !== 'object') throw new Error(`包 ${packId} 的第 ${index + 1} 个文件不是对象`);
  const name = text(raw.name, 240);
  if (!/\.gguf$/i.test(name)) throw new Error(`包 ${packId} 的文件名必须是 .gguf：${name}`);
  const size = num(raw.size);
  if (!size) throw new Error(`包 ${packId} 的文件 ${name} 缺少真实字节数`);
  const sha256 = text(raw.sha256 || raw.sha256Hash, 64).toLowerCase();
  if (!SHA_RE.test(sha256)) throw new Error(`包 ${packId} 的文件 ${name} 缺少合法 SHA256`);
  const url = text(raw.url, 4096);
  let parsed;
  try { parsed = new URL(url); } catch (_) { throw new Error(`包 ${packId} 的文件 ${name} URL 非法`); }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error(`包 ${packId} 的文件 ${name} 只允许 http/https`);
  const sizeGB = +(size / 1024 ** 3).toFixed(2);
  return {
    name,
    size,
    sizeGB,
    sha256,
    repo: text(raw.repo, 200),
    revision: text(raw.revision, 80),
    path: text(raw.path || name, 240),
    url,
    mmproj: !!raw.mmproj,
    kind: text(raw.kind, 24),
  };
}

function normalizePack(raw, index, seen) {
  if (!raw || typeof raw !== 'object') throw new Error(`第 ${index + 1} 个模型包不是对象`);
  const id = text(raw.id, 80);
  if (!ID_RE.test(id)) throw new Error(`第 ${index + 1} 个模型包 id 非法：${id || '(空)'}`);
  if (seen.has(id)) throw new Error(`模型包 id 重复：${id}`);
  seen.add(id);
  const title = text(raw.title, 120);
  if (!title) throw new Error(`模型包 ${id} 缺少 title`);
  const rawFiles = Array.isArray(raw.files) ? raw.files : [];
  if (!rawFiles.length || rawFiles.length > 16) throw new Error(`模型包 ${id} 的 files 数量必须在 1 到 16 之间`);
  const files = rawFiles.map((f, i) => normalizeFile(f, id, i));
  if (new Set(files.map(f => f.name)).size !== files.length) throw new Error(`模型包 ${id} 内有重复文件名`);
  const total = files.reduce((n, f) => n + f.size, 0);
  return {
    id,
    title,
    family: text(raw.family || title, 80),
    role: text(raw.role || 'main', 24),
    roleName: text(raw.roleName || '主智能体', 80),
    tier: text(raw.tier || '自定义', 80),
    sizeGB: +(total / 1024 ** 3).toFixed(2),
    recommended: !!raw.recommended,
    why: text(raw.why, 500),
    runtime: text(raw.runtime, 24),
    engineFamily: text(raw.engineFamily, 40),
    files,
  };
}

function validatePayload(payload) {
  const list = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.packs) ? payload.packs : null);
  if (!list) throw new Error('远程目录缺少 packs 数组');
  if (list.length > MAX_PACKS) throw new Error(`模型包数量超过 ${MAX_PACKS}`);
  const seen = new Set();
  return list.map((p, i) => normalizePack(p, i, seen));
}

function mergePacks(base, remote, mode) {
  const builtin = Array.isArray(base) && base.length ? base : PACKS;
  if (!Array.isArray(remote) || mode === 'replace') return remote && remote.length ? remote : builtin;
  const map = new Map(builtin.map(p => [p.id, p]));
  for (const p of remote) map.set(p.id, p);
  return Array.from(map.values());
}

async function fetchPayload(url, timeoutMs) {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(Math.max(1000, Number(timeoutMs) || 8000)),
    headers: { accept: 'application/json' },
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const len = Number(res.headers.get('content-length') || 0);
  if (len && len > MAX_BYTES) throw new Error('远程目录超过 12MB，拒绝解析');
  const body = await res.text();
  if (body.length > MAX_BYTES) throw new Error('远程目录超过 12MB，拒绝解析');
  return JSON.parse(body);
}

function packsDigest(packs) {
  return crypto.createHash('sha256').update(JSON.stringify(packs)).digest('hex').slice(0, 16);
}

async function load(opts) {
  const o = opts || {};
  const base = Array.isArray(o.fallback) && o.fallback.length ? o.fallback : PACKS;
  const url = text(o.url, 4096);
  const ttlSec = Math.max(0, Number(o.ttlSec == null ? 3600 : o.ttlSec) || 0);
  const timeoutMs = Math.max(1000, Number(o.timeoutMs || 8000));
  const cacheDir = text(o.cacheDir, 4096);
  const mode = o.mode === 'replace' ? 'replace' : 'merge';
  const now = Date.now();

  if (!url) {
    return { packs: base, source: 'builtin', fetchedAt: 0, cachePath: '', digest: packsDigest(base), error: '' };
  }

  const cache = readCache(cacheDir);
  const fresh = cache && cache.url === url && ttlSec > 0 && now - Number(cache.fetchedAt || 0) < ttlSec * 1000;
  if (fresh && !o.force) {
    return {
      packs: mergePacks(base, cache.packs, mode), source: 'cache', fetchedAt: cache.fetchedAt,
      cachePath: cacheFile(cacheDir), digest: cache.digest || packsDigest(cache.packs), error: '',
    };
  }

  try {
    const payload = await fetchPayload(url, timeoutMs);
    const parsed = validatePayload(payload);
    const fetchedAt = now;
    const digest = packsDigest(parsed);
    const savedPath = writeCache(cacheDir, { version: CACHE_VERSION, url, fetchedAt, packs: parsed, digest });
    return {
      packs: mergePacks(base, parsed, mode), source: 'remote', fetchedAt,
      cachePath: savedPath, digest, error: '', remoteCount: parsed.length,
    };
  } catch (err) {
    const raw = err && err.message ? err.message : String(err);
    const message = /fetch failed|ECONNREFUSED|ENOTFOUND|timed out/i.test(raw)
      ? '远程目录不可达或连接超时'
      : raw;
    if (cache && Array.isArray(cache.packs) && cache.packs.length) {
      return {
        packs: mergePacks(base, cache.packs, mode), source: 'stale-cache',
        fetchedAt: Number(cache.fetchedAt || 0), cachePath: cacheFile(cacheDir),
        digest: cache.digest || packsDigest(cache.packs), error: message,
      };
    }
    return {
      packs: base, source: 'builtin-fallback', fetchedAt: 0, cachePath: '',
      digest: packsDigest(base), error: message,
    };
  }
}

module.exports = {
  load, validatePayload, normalizePack, mergePacks, packsDigest,
  cacheFile, readCache, writeCache, CACHE_VERSION, MAX_PACKS,
};
