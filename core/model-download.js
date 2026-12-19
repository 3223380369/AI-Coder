'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const catalog = require('./model-catalog');
const VERSION = require('../package.json').version;

const jobs = new Map();

function request(url, headers, cb, idleSec) {
  const u = new URL(url);
  const mod = u.protocol === 'http:' ? http : https;
  const req = mod.get(u, { headers: Object.assign({ 'User-Agent': 'AI-Coder/' + VERSION }, headers) }, res => cb(req, res));
  req.on('error', err => cb(req, null, err));
  const idle = Math.max(0, Number(idleSec) || 0);
  if (idle > 0) req.setTimeout(idle * 1000, () => req.destroy(new Error('连接空闲超过 ' + idle + ' 秒')));
  return req;
}

function follow(url, headers, cb, depth, idleSec) {
  if ((depth || 0) > 8) return cb(null, null, new Error('重定向过多'));
  const req = request(url, headers, (r, res, err) => {
    if (err) return cb(r, null, err);
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
      res.resume();
      const next = new URL(res.headers.location, url).toString();
      return follow(next, headers, cb, (depth || 0) + 1, idleSec);
    }
    cb(r, res, null);
  }, idleSec);
  return req;
}

function sizeText(n) {
  if (!n) return '0 B';
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + 'GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + 'MB';
  return Math.round(n / 1024) + 'KB';
}

function expectedBytes(file) {
  const exact = Number(file && file.size);
  if (Number.isFinite(exact) && exact >= 0) return { bytes: Math.floor(exact), exact: true };
  const gb = Number(file && file.sizeGB);
  if (Number.isFinite(gb) && gb > 0) return { bytes: Math.round(gb * 1024 ** 3), exact: false };
  return { bytes: 0, exact: false };
}

function expectedHash(file) {
  const hash = String((file && (file.sha256 || file.sha256Hash)) || '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(hash) ? hash : '';
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const rs = fs.createReadStream(file);
    rs.on('error', reject);
    rs.on('data', chunk => h.update(chunk));
    rs.on('end', () => resolve(h.digest('hex')));
  });
}

// 有些上游仓库把同一模型的权重重新打包过（架构不变、字节数差一点）。主指纹之外允许登记旧版指纹，
// 命中旧版时照样认可用，避免为几 KB 差异把几个 G 的权重白下一遍。
function altFingerprints(file) {
  const list = Array.isArray(file && file.alts) ? file.alts : [];
  return list
    .map(a => ({ size: Number(a && a.size) || 0, sha256: String((a && a.sha256) || '').trim().toLowerCase() }))
    .filter(a => /^[0-9a-f]{64}$/.test(a.sha256));
}

async function verifyFile(file, expected, hash, meta) {
  let size = 0;
  try { size = fs.statSync(file).size; } catch (_) { return { ok: false, reason: 'missing' }; }
  const alts = altFingerprints(meta || expected);
  const altSizeOk = alts.some(a => a.size > 0 && size === a.size);
  if (expected.bytes > 0) {
    const sizeOk = expected.exact ? size === expected.bytes : size >= expected.bytes * 0.97;
    if (!sizeOk && !altSizeOk) return { ok: false, reason: 'size', size };
  }
  if (hash) {
    const actual = await sha256File(file);
    if (actual === hash) return { ok: true, size };
    if (alts.some(a => a.sha256 === actual && (!a.size || a.size === size))) return { ok: true, size, legacy: true };
    return { ok: false, reason: 'sha256', size, actual };
  }
  return { ok: true, size };
}

async function downloadFile(file, dir, onProgress, shouldStop, settings) {
  fs.mkdirSync(dir, { recursive: true });
  const final = path.join(dir, file.name);
  const part = final + '.part';
  const expected = expectedBytes(file);
  const hash = expectedHash(file);
  const idleSec = Math.max(0, Number((settings && settings.modelDownloadIdleSec) == null ? 60 : settings.modelDownloadIdleSec));

  // 已完成的文件必须同时通过大小和 SHA256；只“看起来够大”不算完成。
  if (fs.existsSync(final)) {
    const ok = await verifyFile(final, expected, hash, file);
    if (ok.ok) return { path: final, skipped: true, size: ok.size, sha256: hash || '', legacy: !!ok.legacy };
    try { fs.unlinkSync(final); } catch (_) {}
  }

  let start = 0;
  try { start = fs.existsSync(part) ? fs.statSync(part).size : 0; } catch (_) { start = 0; }
  if (expected.exact && start > expected.bytes) {
    try { fs.unlinkSync(part); } catch (_) {}
    start = 0;
  }

  return await new Promise((resolve, reject) => {
    const headers = start > 0 ? { Range: 'bytes=' + start + '-' } : {};
    const req = follow(file.url, headers, (r, res, err) => {
      if (err) return reject(err);
      if (!res) return reject(new Error('没有响应'));
      if (![200, 206].includes(res.statusCode)) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode + '：' + file.url));
      }
      // 服务器忽略 Range 时不能把旧 .part 当成新数据继续追加。
      const append = res.statusCode === 206 && start > 0;
      if (!append) start = 0;
      const totalHeader = Number(res.headers['content-length'] || 0);
      const total = totalHeader ? totalHeader + (append ? start : 0) : expected.bytes;
      let received = start;
      let last = 0;
      let lastBytes = start;
      let lastAt = Date.now();
      let ws;
      try {
        ws = fs.createWriteStream(part, { flags: append ? 'a' : 'w' });
      } catch (e) { res.resume(); return reject(e); }
      let done = false;
      const finish = async (e) => {
        if (done) return;
        done = true;
        try { if (ws && !ws.destroyed) ws.destroy(); } catch (_) {}
        if (e) return reject(e);
        try {
          const n = fs.statSync(part).size;
          if (expected.bytes > 0) {
            const bad = expected.exact ? n !== expected.bytes : n < expected.bytes * 0.97;
            if (bad) {
              // 短文件保留 .part 供续传；超长文件说明源或追加逻辑异常，直接丢弃。
              if (expected.exact && n > expected.bytes) { try { fs.unlinkSync(part); } catch (_) {} }
              return reject(new Error('文件不完整：' + sizeText(n) + ' / ' + sizeText(expected.bytes)));
            }
          }
          if (hash) {
            const actual = await sha256File(part);
            if (actual !== hash) {
              try { fs.unlinkSync(part); } catch (_) {}
              return reject(new Error('SHA256 不匹配：期望 ' + hash + '，实际 ' + actual));
            }
          }
          fs.renameSync(part, final);
          resolve({ path: final, size: n, sha256: hash || '', verified: true });
        } catch (e2) { reject(e2); }
      };
      res.on('data', chunk => {
        if (shouldStop && shouldStop()) { req.destroy(); return finish(new Error('已取消')); }
        received += chunk.length;
        const now = Date.now();
        if (now - last > 300) {
          const speed = Math.max(0, (received - lastBytes) / Math.max(0.001, (now - lastAt) / 1000));
          last = now; lastBytes = received; lastAt = now;
          onProgress && onProgress({ received, total, percent: total ? Math.min(100, received / total * 100) : 0, speed });
        }
      });
      res.on('error', e => finish(e));
      ws.on('error', e => finish(e));
      ws.on('finish', () => finish(null));
      res.pipe(ws);
      req.on('error', e => finish(e));
    }, 0, idleSec);
    if (shouldStop) {
      const t = setInterval(() => {
        if (shouldStop()) { clearInterval(t); req.destroy(); }
      }, 800);
      req.on('close', () => clearInterval(t));
    }
  });
}

async function downloadPack(opts) {
  const { id, dir, emit, shouldStop, settings, pack: suppliedPack } = opts || {};
  const pack = suppliedPack || catalog.get(id);
  if (!pack) throw new Error('模型包不存在：' + id);
  if (!Array.isArray(pack.files) || !pack.files.length) throw new Error('模型包没有可下载文件：' + id);
  if (!dir) throw new Error('没有模型目录');
  const target = path.resolve(dir);
  const items = [];
  for (let i = 0; i < pack.files.length; i++) {
    const f = pack.files[i];
    emit && emit({ id, status: 'start', fileIndex: i, file: f.name, title: pack.title, total: pack.files.length });
    const r = await downloadFile(f, target, p => emit && emit({
      id, status: 'progress', fileIndex: i, file: f.name, title: pack.title,
      received: p.received, total: p.total, percent: p.percent,
    }), shouldStop, settings);
    items.push({ file: f.name, path: r.path, size: r.size, sha256: r.sha256 || '', verified: !!r.verified, skipped: !!r.skipped });
    emit && emit({ id, status: 'fileDone', fileIndex: i, file: f.name, saved: r.path, title: pack.title, size: r.size, sha256: r.sha256 || '', verified: !!r.verified, skipped: !!r.skipped });
  }
  emit && emit({ id, status: 'done', title: pack.title, dir: target, files: items });
  return { ok: true, id, dir: target, files: items };
}

function cancel(id) {
  const j = jobs.get(id);
  if (j) j.canceled = true;
  return !!j;
}

function isCanceled(id) { const j = jobs.get(id); return !!(j && j.canceled); }

function begin(id) { jobs.set(id, { canceled: false }); }
function end(id) { jobs.delete(id); }

module.exports = { downloadPack, begin, end, cancel, isCanceled, downloadFile, sizeText, verifyFile, sha256File, expectedBytes, expectedHash };
