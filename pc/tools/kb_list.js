'use strict';

const kb = require('../core/kb');

module.exports = {
  name: 'kb_list',
  description: '列出本地知识库已导入的资料（id、标题、来源、段数、字符数），用于核对或选择要删除的文档。',
  parameters: {
    type: 'object',
    properties: {
      top_n: { type: 'integer', description: '最多列出多少条，默认 50，最大 200' },
    },
    required: [],
  },
  async run(args) {
    const docs = kb.loadDocs();
    const n = Math.max(1, Math.min(200, Number(args.top_n) || 50));
    if (!docs.length) return { ok: true, output: '本地知识库还是空的。用 kb_add 导入工作区文本文件。' };
    const list = docs.slice(0, n);
    return {
      ok: true,
      output: `知识库共 ${docs.length} 篇（显示 ${list.length} 篇）：\n` + list.map(d =>
        `- ${d.id} | ${d.title} | ${d.chunks || 0} 段 / ${d.chars || 0} 字${d.source ? ' | ' + d.source : ''}`
      ).join('\n'),
    };
  },
};
