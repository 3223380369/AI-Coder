'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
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

async function downloadFile(file, dir, onProgress, shouldStop, settings) {
  fs.mkdirSync(dir, { recursive: true });
  const final = path.join(dir, file.name);
  const part = final + '.part';
  const expected = Math.round(Number(file.sizeGB || 0) * 1024 ** 3);
  const idleSec = Math.max(0, Number((settings && settings.modelDownloadIdleSec) == null ? 60 : settings.modelDownloadIdleSec));
  try {
    if (fs.existsSync(final)) {
      const n = fs.statSync(final).size;
      if (!expected || n >= expected * 0.97) return { path: final, skipped: true, size: n };
    }
  } catch (_) {}
  let start = 0;
  try { start = fs.existsSync(part) ? fs.statSync(part).size : 0; } catch (_) { start = 0; }
  return await new Promise((resolve, reject) => {
    const headers = start > 0 ? { Range: 'bytes=' + start + '-' } : {};
    const req = follow(file.url, headers, (r, res, err) => {
      if (err) return reject(err);
      if (!res) return reject(new Error('没有响应'));
      if (![200, 206].includes(res.statusCode)) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode + '：' + file.url));
      }
      const totalHeader = Number(res.headers['content-length'] || 0);
      const total = totalHeader ? totalHeader + (res.statusCode === 206 ? start : 0) : expected;
      let received = start;
      let last = 0;
      let ws;
      try {
        ws = fs.createWriteStream(part, { flags: res.statusCode === 206 ? 'a' : 'w' });
      } catch (e) { res.resume(); return reject(e); }
      let done = false;
      const finish = (e) => {
        if (done) return;
        done = true;
        if (!ws.closed) ws.close(() => {});
        if (e) return reject(e);
        try {
          const n = fs.statSync(part).size;
          if (expected && n < expected * 0.97) return reject(new Error('文件不完整：' + sizeText(n) + ' / ' + sizeText(expected)));
          fs.renameSync(part, final);
          resolve({ path: final, size: n, skipped: false });
        } catch (e2) { reject(e2); }
      };
      res.on('data', chunk => {
        if (shouldStop && shouldStop()) { req.destroy(); return finish(new Error('已取消')); }
        received += chunk.length;
        const now = Date.now();
        if (now - last > 300) {
          last = now;
          onProgress && onProgress({ received, total, percent: total ? Math.min(100, received / total * 100) : 0, speed: received - start });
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
  const { id, dir, emit, shouldStop, settings } = opts || {};
  const pack = catalog.get(id);
  if (!pack) throw new Error('模型包不存在：' + id);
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
    items.push({ file: f.name, path: r.path, size: r.size });
    emit && emit({ id, status: 'fileDone', fileIndex: i, file: f.name, saved: r.path, title: pack.title });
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

module.exports = { downloadPack, begin, end, cancel, isCanceled, downloadFile, sizeText };
