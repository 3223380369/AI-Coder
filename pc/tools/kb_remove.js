'use strict';

const kb = require('../core/kb');

module.exports = {
  name: 'kb_remove',
  description: '从本地知识库删除一篇资料，可按文档 id 或精确标题删除；删除前先用 kb_list 核对。',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: '文档 id（kb_list 返回的第一列）' },
      title: { type: 'string', description: '文档标题；与 id 二选一，标题需完全一致' },
    },
    required: [],
  },
  async run(args) {
    const id = String(args.id || '').trim();
    const title = String(args.title || '').trim();
    if (!id && !title) return { ok: false, output: '需要 id 或 title' };
    const docs = kb.loadDocs();
    const doc = id ? docs.find(d => d.id === id) : docs.find(d => d.title === title);
    if (!doc) return { ok: false, output: '没有找到对应资料；先用 kb_list 查看现有 id 和标题' };
    kb.removeDoc(doc.id);
    return { ok: true, output: `已从知识库删除：${doc.title}（${doc.id}）` };
  },
};
