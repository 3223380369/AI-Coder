'use strict';

// 检索通道回归：bing 的 RSS 通道拿不到结果时必须能退回网页兜底，不能因为漏引用函数直接抛错。
const assert = require('assert');
const engines = require('../core/research-engines');

(async () => {
  const seen = [];
  const opts = {
    fetchText: async (url) => {
      seen.push(url);
      if (/format=rss|rss/i.test(url)) return '<rss></rss>'; // RSS 空结果，触发 HTML 兜底
      return '<html><body><li class="b_algo"><a href="https://example.com/x">示例标题</a><p>摘要内容</p></li></body></html>';
    },
  };
  const items = await engines.searchSource('bing', '大模型显存估算', 1, opts);
  assert.ok(seen.length >= 2, '应先走 RSS 再走网页兜底：' + JSON.stringify(seen));
  assert.ok(seen.some(u => /bing\.com\/search.*q=/.test(decodeURIComponent(u))), '兜底地址必须是可用的搜索网址：' + JSON.stringify(seen));
  assert.ok(Array.isArray(items), 'bing 通道必须返回数组，不能抛错');
  assert.ok(items.length >= 1, '兜底页面里的结果应被解析出来');

  // 逐个通道跑一遍，确认没有“缺函数/未定义”这类运行期错误（解析不到结果属于正常业务提示）。
  for (const name of Object.keys(engines.SEARCHERS)) {
    const r = await engines.searchSource(name, '测试查询', 1, {
      fetchText: async (url) => (/rss/i.test(url) ? '<rss></rss>' : '<html></html>'),
    }).then(v => ({ v }), e => ({ error: e.message }));
    assert.ok(!r.error || !/is not defined|is not a function|Cannot read/.test(r.error), name + ' 通道不应报编码错误：' + r.error);
  }
  console.log('search engine channels passed');
})().catch(e => { console.error(e); process.exit(1); });
