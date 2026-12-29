'use strict';
// 知识库检索回归：相关查询要命中，泛词组合与无关查询要拒绝。
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });
const kb = require('../core/kb');

const out = { stats: kb.stats(), cases: [] };
for (const q of ['本地核对笔记', 'openalex 接口', 'openalex 数据来源', '文件 保存', '代码 文件', '贪吃蛇小游戏', '怎么给手机打包安装包']) {
  const hits = kb.search(q, '', 3, 0.3);
  out.cases.push({
    query: q,
    hitCount: hits.length,
    hits: hits.map(h => ({ title: h.doc.title, score: Number(h.score.toFixed(3)) })),
  });
}
console.log(JSON.stringify(out, null, 2));
