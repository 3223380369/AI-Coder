'use strict';

const fs = require('fs');
const path = require('path');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const VERSION = require('../package.json').version;

module.exports = {
  name: 'download_file',
  description: '把 http/https 文件流式下载到工作区，支持断点续传；默认按磁盘余量，不设固定的 100MB/2GB 上限。用于模型、工具包和公开数据。',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'http/https 直链' },
      path: { type: 'string', description: '工作区内的目标相对路径' },
      max_mb: { type: 'integer', description: '可选大小上限；0 或省略表示按磁盘余量，不限制' },
    },
    required: ['url', 'path'],
  },
  async run(args, ctx) {
    const url = String(args.url || '');
    if (!/^https?:\/\//i.test(url)) return { ok: false, output: '只支持 http/https' };
    const ws = path.resolve(ctx.workspace || '.');
    const dest = path.resolve(ws, String(args.path || ''));
    const win = process.platform === 'win32';
    const a = win ? dest.toLowerCase() : dest;
    const r = win ? ws.toLowerCase() : ws;
    if (a === r || !a.startsWith(r + path.sep)) return { ok: false, output: '目标必须在工作区内' };

    const settings = ctx.settings || {};
    const argCap = Math.max(0, Number(args.max_mb) || 0);
    const setCap = Math.max(0, Number(settings.downloadCapMb) || 0);
    const maxBytes = (argCap || setCap || 0) * 1024 * 1024;
    const part = dest + '.part';
    fs.mkdirSync(path.dirname(dest), { recursive: true });

    let start = 0;
    try { start = fs.statSync(part).size; } catch (_) {}
    const headers = { 'User-Agent': 'AI-Coder/' + VERSION };
    if (start > 0) headers.Range = 'bytes=' + start + '-';

    const ac = new AbortController();
    const timeoutSec = Math.max(0, Number(settings.downloadTimeoutSec) || 0);
    const timer = timeoutSec > 0 ? setTimeout(() => ac.abort(), timeoutSec * 1000) : null;
    try {
      const res = await fetch(url, { headers, signal: ac.signal, redirect: 'follow' });
      if (res.status === 416 && start > 0) {
        fs.renameSync(part, dest);
        return { ok: true, output: '已存在完整文件：' + path.relative(ws, dest) };
      }
      if (!res.ok) return { ok: false, output: 'HTTP ' + res.status };
      if (!res.body) return { ok: false, output: '服务器没有返回文件流' };

      const append = start > 0 && res.status === 206;
      if (start > 0 && !append) start = 0;
      const len = Number(res.headers.get('content-length') || 0);
      const expected = len + start;

      // 磁盘余量检查：保留多少空间由设置控制，0 表示不预留。
      const reserveMb = Math.max(0, Number(settings.downloadReserveMb) || 0);
      try {
        const st = await fs.promises.statfs(path.dirname(dest));
        const free = Number(st.bavail) * Number(st.bsize);
        const need = (len || 0) + reserveMb * 1024 * 1024;
        if (free < need) {
          return { ok: false, output: '磁盘余量不足：需要约 ' + Math.ceil(need / 1048576) + 'MB，可用 ' + Math.floor(free / 1048576) + 'MB' };
        }
      } catch (_) {}

      if (maxBytes && len && expected > maxBytes) {
        return { ok: false, output: '文件约 ' + Math.ceil(expected / 1048576) + 'MB，超过设定上限 ' + Math.ceil(maxBytes / 1048576) + 'MB' };
      }

      let written = start;
      const counter = new Transform({
        transform(chunk, enc, cb) {
          written += chunk.length;
          if (maxBytes && written > maxBytes) return cb(new Error('下载超过设定上限 ' + Math.ceil(maxBytes / 1048576) + 'MB'));
          cb(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(part, { flags: append ? 'a' : 'w' }));
      fs.renameSync(part, dest);
      const size = fs.statSync(dest).size;
      return { ok: true, output: '已下载 ' + path.relative(ws, dest) + '（' + (size / 1048576).toFixed(2) + ' MB）' };
    } catch (e) {
      return { ok: false, output: '下载失败：' + (e && e.message ? e.message : e) + '；已保留 .part 供续传' };
    } finally {
      clearTimeout(timer);
    }
  },
};
