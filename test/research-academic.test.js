'use strict';

const assert = require('assert');
const research = require('../core/research');
const profile = require('../core/research-profile');

const fetchText = async (url) => {
  if (url.includes('export.arxiv.org')) {
    return `<feed><entry><title>Test Paper</title><id>http://arxiv.org/abs/2601.00001v1</id><summary>An abstract about retrieval.</summary><published>2026-01-02T00:00:00Z</published><author><name>Alice</name></author></entry></feed>`;
  }
  if (url.includes('semanticscholar.org')) {
    return JSON.stringify({ data: [{ title: 'Semantic Paper', abstract: 'S2 abstract', url: 'https://www.semanticscholar.org/paper/abc', year: 2026, citationCount: 7, venue: 'TestConf', authors: [{ name: 'Bob' }] }] });
  }
  if (url.includes('openalex.org')) {
    return JSON.stringify({ results: [{ title: 'OpenAlex Paper', doi: 'https://doi.org/10.1/test', publication_year: 2025, cited_by_count: 12, abstract_inverted_index: { Retrieval: [0], works: [1] }, authorships: [{ author: { display_name: 'Carol' } }], primary_location: { source: { display_name: 'Journal' } } }] });
  }
  if (url.includes('esearch.fcgi')) {
    return JSON.stringify({ esearchresult: { idlist: ['123'] } });
  }
  if (url.includes('esummary.fcgi')) {
    return JSON.stringify({ result: { uids: ['123'], 123: { title: 'PubMed Paper', source: 'Test Journal', pubdate: '2025', authors: [{ name: 'Dan' }] } } });
  }
  if (url.includes('api.github.com')) throw new Error('not used');
  return '{}';
};

(async () => {
  const arxiv = await research.search('retrieval augmented generation', { source: 'arxiv', fetchText });
  assert.ok(arxiv.items.length >= 1);
  assert.ok(/arxiv/.test(arxiv.items[0].url));

  const semantic = await research.search('retrieval augmented generation', { source: 'semantic', fetchText });
  assert.strictEqual(semantic.items[0].title, 'Semantic Paper');

  const openalex = await research.search('retrieval augmented generation', { source: 'openalex', fetchText });
  assert.strictEqual(openalex.items[0].title, 'OpenAlex Paper');
  assert.ok(openalex.items[0].snippet.includes('Retrieval works'));

  const pubmed = await research.search('metformin diabetes', { source: 'pubmed', fetchText });
  assert.strictEqual(pubmed.items[0].title, 'PubMed Paper');
  assert.ok(pubmed.items[0].url.includes('pubmed.ncbi.nlm.nih.gov/123'));

  // Bing 的 cc=cn + zh-Hans 会让英文技术查询返回 0 条或导航站；固定走英文市场参数。
  const bingUrl = research.searchUrl('bing', 'OpenAlex API official documentation', 1);
  assert.ok(bingUrl.includes('setlang=en') && bingUrl.includes('cc=us'));
  assert.ok(!bingUrl.includes('setlang=zh-Hans') && !bingUrl.includes('cc=cn'));

  // 文档/API 类问题不能因为出现 OpenAlex/arXiv 这类实体名就放开学术源；只有明确找论文/文献时才开。
  assert.strictEqual(research.sourceAllowedForQuery('openalex', 'OpenAlex API official documentation', {}), false);
  assert.strictEqual(research.sourceAllowedForQuery('arxiv', 'retrieval augmented generation', {}), false);
  assert.strictEqual(research.sourceAllowedForQuery('openalex', 'OpenAlex 上的论文和文献综述', {}), true);
  assert.strictEqual(research.sourceAllowedForQuery('openalex', 'OpenAlex API official documentation', { academic: true }), true);

  // 第三方站不能靠标题里的“官方文档”或子域名冒充官方文档；官方 Help Center 必须排在内容农场前面。
  assert.deepStrictEqual(research.queryEntities('OpenAlex API official documentation'), ['openalex']);
  assert.ok(research.isContentFarm('https://openalex.aiproducthub.cn/'));
  assert.ok(!research.isContentFarm('https://docs.openalex.org/'));
  const farm = { title: 'docs-sync：OpenAI 官方文档同步神器 - AIProductHub', url: 'https://aiproducthub.cn/docs', source: 'official-docs', snippet: 'OpenAI 文档同步' };
  const official = { title: 'OpenAlex Help Center', url: 'https://docs.openalex.org', source: 'official-docs', snippet: 'API reference documents the REST API' };
  assert.ok(
    research.scoreItem(official, 1, {}, 'OpenAlex API official documentation')
      > research.scoreItem(farm, 0, {}, 'OpenAlex API official documentation'),
    '官方文档应排在第三方内容农场前面'
  );
  const thirdParty = { title: 'OpenAlex 第三方介绍', url: 'https://www.ai4editor.org.cn/tools/openalex', source: 'bing', snippet: 'OpenAlex 工具介绍' };
  assert.ok(
    research.scoreItem(official, 3, {}, 'OpenAlex API 的官方文档地址和核心能力')
      > research.scoreItem(thirdParty, 0, {}, 'OpenAlex API 的官方文档地址和核心能力'),
    '官方文档应压过标题里带实体名的第三方介绍'
  );

  // 远程/高配自动推荐到 ultra；用户显式覆盖不得被截断。
  const auto = profile.resolve({ provider: 'remote', remoteBase: 'https://api.example.com', ctx: 65536 });
  assert.strictEqual(auto.preset, 'ultra');
  assert.ok(auto.depth >= 16 && auto.sources >= 48 && auto.concurrency >= 32);

  const custom = profile.resolve({ researchPreset: 'ultra', deepResearchDepth: 30, deepResearchSources: 200, deepResearchConcurrency: 64, deepResearchGapRounds: 10, ctx: 65536 });
  assert.strictEqual(custom.depth, 30);
  assert.strictEqual(custom.sources, 200);
  assert.strictEqual(custom.concurrency, 64);
  assert.strictEqual(custom.gapRounds, 10);

  console.log('research academic/profile checks passed');
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
