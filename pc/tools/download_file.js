'use strict';

const fs = require('fs');
const path = require('path');

module.exports = {
  name: 'download_file',
  description: '把 http/https 文件下载到工作区指定路径，默认上限 100MB；用于拉取模型、工具包和公开数据。',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'http/https 直链' },
      path: { type: 'string', description: '工作区内的目标相对路径' },
      max_mb: { type: 'integer', description: '大小上限，默认 100' },
    },
    required: ['url', 'path'],
  },
  async run(args, ctx) {
    const url = String(args.url || '');
    if (!/^https?:\/\//i.test(url)) return { ok: false, output: '只支持 http/https' };
    const ws = path.resolve(ctx.workspace);
    const dest = path.resolve(ws, String(args.path || ''));
    if (!dest.startsWith(ws) || dest === ws) return { ok: false, output: '目标必须在工作区内' };
    const max = Math.max(1, Math.min(2048, Number(args.max_mb) || 100)) * 1024 * 1024;
    const res = await fetch(url, { signal: AbortSignal.timeout(120000), redirect: 'follow' });
    if (!res.ok) return { ok: false, output: 'HTTP ' + res.status };
    const len = Number(res.headers.get('content-length') || 0);
    if (len && len > max) return { ok: false, output: '文件 ' + Math.round(len / 1048576) + 'MB，超过上限' };
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > max) return { ok: false, output: '下载后超过大小上限' };
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    return { ok: true, output: '已下载 ' + path.relative(ws, dest) + '（' + Math.round(buf.length / 1024) + ' KB）' };
  },
};
