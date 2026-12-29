'use strict';
// 1) 新闻：测几个国内科技媒体的 RSS 能不能直接拿到今天的条目（RSS 带发布时间，天然能筛“今天”）
// 2) GitHub：单独跑 github 通道，看现在是不是又被 403 限流
const research = require('D:/codeagent/pc/core/research.js');

async function get(url, timeout) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout || 12000);
  try {
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept': 'application/rss+xml,application/xml,text/xml,*/*',
      },
      signal: ctrl.signal, redirect: 'follow',
    });
    const buf = Buffer.from(await r.arrayBuffer());
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    const txt = /gbk|gb2312|gb18030/.test(ct) ? new TextDecoder('gbk').decode(buf) : buf.toString('utf8');
    return { status: r.status, txt };
  } finally { clearTimeout(timer); }
}

const FEEDS = [
  ['IT之家', 'https://www.ithome.com/rss/'],
  ['36氪', 'https://36kr.com/feed'],
  ['cnBeta', 'https://www.cnbeta.com.tw/backend.php'],
  ['澎湃科技', 'https://www.thepaper.cn/rss_newsDetail_25950.xml'],
  ['少数派', 'https://sspai.com/feed'],
];

(async () => {
  console.log('### 一、RSS 可用性（看能不能解析出条目 + 发布时间）');
  for (const [name, url] of FEEDS) {
    try {
      const { status, txt } = await get(url, 10000);
      const items = txt.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
      const first = items[0] || '';
      const title = (first.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i) || [])[1] || '';
      const date = (first.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '';
      console.log(`${name}: status=${status} 长度=${txt.length} 条目=${items.length} 首条时间=${date.replace(/\s+/g, ' ').trim()} 标题=${title.replace(/\s+/g, ' ').slice(0, 40)}`);
    } catch (e) { console.log(`${name}: 失败 ${e.message}`); }
  }

  console.log('\n### 二、GitHub 通道单独跑');
  const settings = { searchEngine: 'bing', searchSources: ['bing'], searchPages: 2, searchMaxPages: 6, researchCandidates: 20, researchPageChars: 5000, researchFetchChars: 18000, siteBlacklist: [] };
  try {
    const r = await research.collect('GitHub 上 llama.cpp 最新版本是多少', {
      fetchText: async (u, t) => (await get(u, t)).txt, settings, sources: ['github'], maxPages: 3, pages: 2, budget: 8000, siteBlacklist: [],
    });
    console.log('条目=' + r.items.length);
    r.items.slice(0, 6).forEach((it, i) => console.log(`  [${i + 1}] ${it.title}  <${it.url}> score=${Math.round(it.score || 0)}`));
    r.issues.forEach(s => console.log('   - ' + s));
  } catch (e) { console.log('报错：' + e.message); }

  console.log('\n### 三、完整检索里 GitHub 通道到底有没有进来源');
  try {
    const r = await research.collect('GitHub 上 llama.cpp 最新版本是多少', {
      fetchText: async (u, t) => (await get(u, t)).txt, settings, sources: ['bing', 'so', 'ddg'], maxPages: 5, pages: 3, budget: 24000, siteBlacklist: [],
    });
    console.log('条目=' + r.items.length);
    r.items.forEach((it, i) => console.log(`  [${i + 1}] src=${it.source} ${it.title.slice(0, 50)} <${research.hostOf(it.url)}> score=${Math.round(it.score || 0)}`));
    console.log('提示：'); r.issues.forEach(s => console.log('   - ' + s));
  } catch (e) { console.log('报错：' + e.message); }
})();
