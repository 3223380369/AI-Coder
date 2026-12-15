'use strict';

const fs = require('fs');
const path = require('path');
const kb = require('../core/kb');
const { inside } = require('./_common');

module.exports = {
  name: 'kb_add',
  description: '把一个工作区文本文件加入本地知识库，供后续 kb_search 检索。只读工作区内文件，不联网。',
  parameters: {
    type: 'object',
    properties: {
      path: { type: 'string', description: '相对工作区的文件路径' },
      title: { type: 'string', description: '资料标题，默认用文件名' },
    },
    required: ['path'],
  },
  async run(args, ctx) {
    if (!ctx.workspace) return { ok: false, output: '没有工作区，不能导入' };
    let full;
    try { full = inside(ctx.workspace, args.path); } catch (e) { return { ok: false, output: e.message }; }
    let stat;
    try { stat = fs.statSync(full); } catch (_) { return { ok: false, output: '文件不存在：' + args.path }; }
    if (!stat.isFile()) return { ok: false, output: '不是文件：' + args.path };
    if (stat.size > 5 * 1024 * 1024) return { ok: false, output: '文件超过 5MB，请先拆分' };
    const text = fs.readFileSync(full, 'utf8');
    if (!text.trim()) return { ok: false, output: '文件为空或不是 UTF-8 文本' };
    const doc = await kb.addDoc({ title: args.title || path.basename(full), text, source: full, base: ctx.base || '' });
    return { ok: true, output: '已加入知识库：' + doc.title + '（' + doc.chunks + ' 段）' };
  },
};
