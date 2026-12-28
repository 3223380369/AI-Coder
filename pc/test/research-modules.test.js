'use strict';
const assert = require('assert');
const text = require('../core/research-text');
const engines = require('../core/research-engines');
const realtime = require('../core/research-realtime');
const research = require('../core/research');

(async () => {
  assert.strictEqual(text.normalizeQuery('帮我查一下 2026年12月18日 OpenAlex 最新版本，给出来源'), 'OpenAlex latest release version');
  assert.strictEqual(text.canonicalUrl('https://example.com/a?utm_source=x&spm=1&id=2#part'), 'https://example.com/a?id=2');
  const page = text.extractText('<html><head><title>标题</title></head><body><nav>导航</nav><article><h1>正文</h1><p>第一段内容。</p><p>第二段内容。</p></article><footer>版权</footer></body></html>', 'https://example.com');
  assert.strictEqual(page.title, '标题');
  assert.ok(page.text.includes('第一段内容'));
  assert.ok(!page.text.includes('导航'));
  assert.ok(!page.text.includes('版权'));

  const searx = await engines.searchSource('searxng', '测试', 1, {
    settings: { searxngUrl: 'http://127.0.0.1:8080' },
    fetchText: async () => JSON.stringify({ results: [{ title: '结果一', url: 'https://example.com/a', content: '摘要内容' }] }),
  });
  assert.strictEqual(searx.length, 1);
  assert.strictEqual(searx[0].source, 'searxng');
  assert.strictEqual(searx[0].title, '结果一');
  await assert.rejects(() => engines.searchSource('searxng', '测试', 1, { settings: {}, fetchText: async () => '{}' }), /未配置 SearXNG 地址/);
  assert.deepStrictEqual(await engines.searchSource('不存在', '测试', 1, {}), []);

  const weather = await realtime.weatherItems('深圳现在天气怎么样', async (url) => {
    if (url.includes('geocoding')) return JSON.stringify({ results: [{ name: '深圳', latitude: 22.5, longitude: 114.1, country: '中国', admin1: '广东' }] });
    // 真实接口的 daily 一定带 time 数组，早先这条假数据漏了它，解析时会被当成“没有日期”跳过。
    return JSON.stringify({ current: { temperature_2m: 26, weather_code: 1 }, daily: { time: ['2026-12-18'], temperature_2m_max: [29], temperature_2m_min: [22], precipitation_probability_max: [10] } });
  });
  assert.strictEqual(weather.length, 1);
  assert.ok(weather[0].title.includes('深圳'));
  assert.ok(weather[0].snippet.includes('26℃'));

  const fx = await realtime.financeItems('美元兑人民币汇率', async () => JSON.stringify({ date: '2026-12-18', rates: { CNY: 7.12 } }));
  assert.strictEqual(fx.length, 1);
  assert.ok(fx[0].snippet.includes('7.1200'));

  assert.strictEqual(research.searchUrl('bing', '测试', 2), text.searchUrl('bing', '测试', 2));
  assert.strictEqual(research.stripHtml('<b>加粗</b>'), '加粗');
  assert.strictEqual(typeof research.searchSource, 'function');
  assert.strictEqual(typeof research.collect, 'function');
  console.log('研究模块拆分检查通过');
})().catch(err => { console.error(err); process.exit(1); });
