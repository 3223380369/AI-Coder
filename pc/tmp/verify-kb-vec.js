'use strict';
// 验证向量检索真的接进知识库：纯语义提问（不含原文关键词）也要能召回。
const fs = require('fs');
const path = require('path');
const store = require('../core/store');
store.init({ getPath: () => process.env.APPDATA });
const kb = require('../core/kb');
const { LlamaService } = require('../core/models');

const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));

(async () => {
  const es = new LlamaService('embed');
  await es.start({
    model: settings.embeddingModel,
    ctx: 1024,
    gpuLayers: settings.gpuLayers,
    threads: settings.threads,
    batch: 512,
    port: 0,
    kind: 'embed',
    loadTimeoutSec: settings.modelLoadTimeoutSec,
    stopTimeoutSec: 5,
  });
  const out = { base: es.base, reindex: await kb.reindex(es.base), cases: [] };
  const queries = [
    '查学术文献数据的开放接口怎么调',
    '这个资料讲的接口地址是什么',
    'openalex 接口',
    '贪吃蛇小游戏',
  ];
  for (const q of queries) {
    const hits = await kb.search(q, es.base, 3, Number(settings.kbMinScore));
    out.cases.push({
      query: q,
      hitCount: hits.length,
      hits: hits.map(h => ({ title: h.doc.title, kw: Number((h.kw || 0).toFixed(3)), cos: Number((h.cos || 0).toFixed(3)), score: Number(h.score.toFixed(3)) })),
    });
  }
  await es.stop();
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
})().catch(e => { console.log(JSON.stringify({ fatal: String((e && e.message) || e) })); process.exit(1); });
