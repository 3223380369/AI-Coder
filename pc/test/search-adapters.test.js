'use strict';

const assert = require('assert');
const http = require('http');
const research = require('../core/research');

function html(title, body) {
  return '<html><head><title>' + title + '</title></head><body><article>' + body + '</article></body></html>';
}

(async () => {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/search')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ results: [
        { title: 'SearXNG 结果 A', url: 'https://a.example.com/doc', content: 'A 内容' },
        { title: 'SearXNG 结果 B', url: 'https://b.example.com/doc', content: 'B 内容' },
      ] }));
      return;
    }
    if (req.url === '/rerank') {
      let raw = '';
      req.on('data', d => { raw += d; });
      req.on('end', () => {
        const body = JSON.parse(raw);
        assert.ok(Array.isArray(body.documents) && body.documents.length === 2, 'rerank 必须收到 2 个文档');
        res.setHeader('Content-Type', 'application/json');
        // 故意把第二条排到第一，验证真的按 reranker 分数重排
        res.end(JSON.stringify({ results: [{ index: 1, relevance_score: 0.91 }, { index: 0, relevance_score: 0.12 }] }));
      });
      return;
    }
    res.setHeader('Content-Type', 'text/html');
    res.end(html('页面', '这是一段足够长的正文，用于让抓取器保留该来源。'));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;

  const settings = {
    searxngUrl: base, rerankUrl: base + '/rerank',
    searchPages: 1, searchMaxPages: 1, researchPageChars: 2000, researchFetchChars: 4000,
    searchSources: ['searxng'],
  };
  const r = await research.collect('测试 SearXNG 与 reranker', {
    settings, sources: ['searxng'], maxPages: 2, maxResults: 2, budget: 20000,
    fetchText: async (url, cap) => {
      const res = await fetch(url, { headers: { 'User-Agent': research.UA } });
      return await res.text();
    },
  });

  assert.ok(r.items.length >= 2, '应拿到 SearXNG 结果');
  assert.strictEqual(r.items[0].url, 'https://b.example.com/doc', 'reranker 应把 B 排到第一：' + r.items.map(x => x.url).join(','));
  assert.ok(r.items.every(x => x.source === 'searxng'), '来源应标记 searxng');
  assert.ok(r.ledger.sources.searxng && r.ledger.sources.searxng.ok, 'ledger 应记录 searxng');
  const block = research.sourceBlock(r.items, { maxChars: 500 });
  assert.ok(!/可信度/.test(block), '来源块不能把排序分标成“可信度”');
  assert.ok(block.includes('[1]'), '来源块应保留引用编号');

  // GitHub 网页抓取会被 403/429；必须走 API readme，把真实 README 正文带进证据，而不是只留仓库简介。
  const ghSearchUrls = [];
  const gh = await research.collect('llama.cpp windows build', {
    settings: { searchSources: ['github'], researchPageChars: 2000, researchFetchChars: 8000 },
    sources: ['github'], pages: 1, maxPages: 1, maxResults: 1,
    fetchText: async (url) => {
      if (/search\/repositories/.test(url)) {
        ghSearchUrls.push(url);
        return JSON.stringify({ items: [{ full_name: 'ggml-org/llama.cpp', html_url: 'https://github.com/ggml-org/llama.cpp', description: 'LLM inference in C/C++', stargazers_count: 90000, language: 'C++', updated_at: '2026-12-16' }] });
      }
      if (/contents\/docs\/build\.md/.test(url)) return '## Windows\n\n- Install Visual Studio 2022 with MSVC or clang as compilers\n- cmake -B build\n- cmake --build build --config Release';
      if (/\/readme$/.test(url)) return '# llama.cpp\n\n[Build](docs/build.md)\n\n## Windows\n\nBuild instructions: cmake -B build -DGGML_CUDA=ON, then cmake --build build.';
      throw new Error('unexpected url ' + url);
    },
  });
  assert.strictEqual(gh.items.length, 1, 'GitHub 结果应保留 1 条');
  assert.ok(/cmake -B build/.test(gh.items[0].text), 'GitHub 证据应包含 README 正文，不能只有仓库简介');
  assert.ok(gh.items[0].text.length > 60, 'GitHub README 正文长度异常');
  assert.ok(gh.items[0].text.startsWith('【关键摘录】'), 'GitHub 证据应把构建关键段前置，避免被 1200 字截断丢掉');
  assert.ok(/Visual Studio 2022/.test(gh.items[0].text.slice(0, 1200)), '关键摘录应包含构建文档中的 Windows 编译器信息');
  assert.strictEqual(gh.items[0].points, 120, '主仓库应获得最高优先级');
  assert.ok(ghSearchUrls.length >= 1 && /in(%3A|:)name/i.test(ghSearchUrls[0]), 'GitHub 应先按项目名 in:name 精确搜索：' + ghSearchUrls[0]);
  server.close();
  console.log('search adapters checks passed');
})().catch(e => { console.error(e); process.exit(1); });
