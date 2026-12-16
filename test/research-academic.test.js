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
