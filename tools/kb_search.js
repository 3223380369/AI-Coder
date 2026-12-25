'use strict';

const kb = require('../core/kb');

module.exports = {
  name: 'kb_search',
  description: '检索本地知识库并返回带 [K1] 编号、标题和来源路径的证据片段。回答本地资料问题时先用它，不要直接猜。',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string', description: '检索问题或关键词' },
      top_n: { type: 'integer', description: '返回片段数量，默认 4，最大 8' },
    },
    required: ['query'],
  },
  async run(args, ctx) {
    const q = String(args.query || '').trim();
    if (!q) return { ok: false, output: 'query 不能为空' };
    const n = Math.max(1, Math.min(8, Number(args.top_n) || 4));
    // 嵌入必须走嵌入服务：聊天模型不支持 /v1/embeddings，用聊天地址只会一直关键词兜底。
    let base = '';
    try {
      base = typeof ctx.getEmbedBase === 'function' ? String((await ctx.getEmbedBase()) || '') : '';
    } catch (_) { base = ''; }
    if (!base) base = String(ctx.base || '');
    const st = ctx.settings || {};
    const hits = await kb.search(q, base, n, Number(st.kbMinScore), Number(st.kbVecMinScore));
    if (!hits.length) return { ok: true, output: '本地知识库没有命中。不要编造资料；可以提示用户先导入文件。' };
    return {
      ok: true,
      output: hits.map((h, i) => `[K${i + 1}] ${h.doc.title}${h.doc.source ? '（' + h.doc.source + '）' : ''}\n${h.text}`).join('\n\n')
        + '\n\n引用时使用 [K1] [K2] 编号；只使用上面出现的资料。',
    };
  },
};

