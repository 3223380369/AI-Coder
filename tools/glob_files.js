'use strict';

const fs = require('fs');
const path = require('path');

function globToRegExp(glob) {
  const g = String(glob || '**/*').replace(/\\/g, '/').replace(/^\//, '');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') { re += '.*'; i++; if (g[i + 1] === '/') i++; }
      else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('\\^$+.|()[]{}'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$', 'i');
}

function walk(absDir, relDir, depth, out, skip, limit) {
  if (out.length >= limit || depth < 0) return;
  let ents = [];
  try { ents = fs.readdirSync(absDir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of ents) {
    if (out.length >= limit) return;
    if (e.name.startsWith('.') || skip.has(e.name)) continue;
    const rel = relDir ? relDir + '/' + e.name : e.name;
    if (e.isDirectory()) walk(path.join(absDir, e.name), rel, depth - 1, out, skip, limit);
    else if (e.isFile()) out.push(rel);
  }
}

module.exports = {
  name: 'glob_files',
  description: '按 glob 在工作区查找文件，返回相对路径；用于定位源码、配置和资源。',
  parameters: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: 'glob，例如 **/*.js 或 src/**/*.ts' },
      path: { type: 'string', description: '起始目录，默认 .' },
      limit: { type: 'integer', description: '最多返回多少条，默认 200' },
    },
    required: ['pattern'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace);
    const base = path.resolve(ws, String(args.path || '.'));
    if (!base.startsWith(ws)) return { ok: false, output: '只能扫描工作区内的路径' };
    const re = globToRegExp(args.pattern);
    const limit = Math.max(1, Math.min(2000, Number(args.limit) || 200));
    const out = [];
    walk(base, '', 16, out, new Set(['node_modules', 'dist', 'build', '.git']), limit);
    const hits = out.filter(x => re.test(x)).slice(0, limit);
    return { ok: true, output: hits.length ? hits.join('\n') : '(没有匹配文件)' };
  },
};
