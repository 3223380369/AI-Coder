'use strict';

const fs = require('fs');
const path = require('path');

function walk(absDir, relDir, depth, out, skip, limit) {
  if (out.length >= limit || depth < 0) return;
  let ents = [];
  try { ents = fs.readdirSync(absDir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of ents) {
    if (out.length >= limit) return;
    if (e.name.startsWith('.') || skip.has(e.name)) continue;
    const rel = relDir ? relDir + '/' + e.name : e.name;
    if (e.isDirectory()) walk(path.join(absDir, e.name), rel, depth - 1, out, skip, limit);
    else if (e.isFile() && /\.(js|jsx|ts|tsx|java|kt|py|go|rs|c|cc|cpp|h|hpp|json|xml|md|txt|yml|yaml|toml|gradle|properties|html|css|sql|sh|ps1)$/i.test(e.name)) out.push(rel);
  }
}

module.exports = {
  name: 'grep_files',
  description: '在工作区文本文件里按正则搜索内容，返回 路径:行号:内容；用于查符号、配置和报错。',
  parameters: {
    type: 'object',
    properties: {
      pattern: { type: 'string', description: '正则表达式' },
      path: { type: 'string', description: '起始目录，默认 .' },
      glob: { type: 'string', description: '可选文件后缀过滤，例如 .js 或 .java' },
      ignore_case: { type: 'boolean', description: '是否忽略大小写' },
      limit: { type: 'integer', description: '最多返回多少条，默认 120' },
    },
    required: ['pattern'],
  },
  async run(args, ctx) {
    const ws = path.resolve(ctx.workspace);
    const base = path.resolve(ws, String(args.path || '.'));
    if (!base.startsWith(ws)) return { ok: false, output: '只能搜索工作区内的路径' };
    let re;
    try { re = new RegExp(String(args.pattern || ''), args.ignore_case ? 'i' : ''); }
    catch (e) { return { ok: false, output: '正则无效：' + e.message }; }
    const limit = Math.max(1, Math.min(500, Number(args.limit) || 120));
    const files = [];
    walk(base, '', 16, files, new Set(['node_modules', 'dist', 'build', '.git']), 5000);
    const suffix = String(args.glob || '').toLowerCase();
    const lines = [];
    for (const rel of files) {
      if (suffix && !rel.toLowerCase().endsWith(suffix)) continue;
      let text = '';
      try {
        const p = path.join(base, rel);
        if (fs.statSync(p).size > 4 * 1024 * 1024) continue;
        text = fs.readFileSync(p, 'utf8');
      } catch (_) { continue; }
      const arr = text.split(/\r?\n/);
      for (let i = 0; i < arr.length; i++) {
        if (re.test(arr[i])) {
          lines.push(rel + ':' + (i + 1) + ': ' + arr[i].trim().slice(0, 240));
          if (lines.length >= limit) break;
        }
      }
      if (lines.length >= limit) break;
    }
    return { ok: true, output: lines.length ? lines.join('\n') : '(没有匹配)' };
  },
};
