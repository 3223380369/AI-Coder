'use strict';
// 只诊断三条卡住的链路：GitHub 项目、今日新闻、日元换算。打印全部提示，不截断。
const research = require('D:/codeagent/pc/core/research.js');
const rt = require('D:/codeagent/pc/core/research-realtime.js');

async function fetchText(url, timeout) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout || 15000);
  try {
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
      },
      signal: ctrl.signal, redirect: 'follow',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (/gbk|gb2312|gb18030/.test(ct)) return new TextDecoder('gbk').decode(buf);
    return buf.toString('utf8');
  } finally { clearTimeout(timer); }
}

const settings = {
  searchEngine: 'bing', searchSources: ['bing', 'so', 'ddg'],
  searchPages: 2, searchMaxPages: 6,
  researchCandidates: 20, researchPageChars: 5000, researchFetchChars: 18000,
  siteBlacklist: [],
};

(async () => {
  console.log('### A. 只走 github 通道');
  try {
    const r = await research.collect('GitHub 上 llama.cpp 最新版本是多少', {
      fetchText, settings, sources: ['github'], maxPages: 3, pages: 2, budget: 8000, siteBlacklist: [],
    });
    console.log('条目=' + r.items.length);
    r.items.slice(0, 6).forEach((it, i) => console.log(`  [${i + 1}] ${it.title}  <${it.url}> src=${it.source} score=${Math.round(it.score || 0)}`));
    console.log('全部提示：'); r.issues.forEach(s => console.log('   - ' + s));
  } catch (e) { console.log('报错：' + e.message); }

  console.log('\n### B. 今日科技新闻：看每条 URL 与频道页判定');
  try {
    const txt = require('D:/codeagent/pc/core/research-text.js');
    const r = await research.collect('今天有什么科技新闻', {
      fetchText, settings, sources: ['bing', 'so'], maxPages: 3, pages: 2, budget: 12000, siteBlacklist: [],
    });
    console.log('条目=' + r.items.length);
    r.items.slice(0, 8).forEach((it, i) => {
      console.log(`  [${i + 1}] ${it.title}  <${it.url}> score=${Math.round(it.score || 0)} 频道页=${txt.isChannelPage(it)}`);
    });
    console.log('全部提示：'); r.issues.forEach(s => console.log('   - ' + s));
  } catch (e) { console.log('报错：' + e.message); }

  console.log('\n### C. 日元换算：拿北京的实时汇率接口试一下');
  try {
    const s = await rt.financeItems('100 日元等于多少人民币', { fetchText });
    console.log('条目=' + s.length);
    s.forEach((it, i) => console.log(`  [${i + 1}] ${it.title} <${it.url}> ${it.snippet}`));
  } catch (e) { console.log('报错：' + e.message); }
})();
