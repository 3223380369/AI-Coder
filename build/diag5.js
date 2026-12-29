'use strict';
// 1) 必应加 site:github.com 能不能直接拿到真仓库
// 2) IT之家 RSS 的单条结构、发布时间、正文摘要长什么样
const research = require('D:/codeagent/pc/core/research.js');

async function get(url, timeout, accept) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout || 12000);
  try {
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.6',
        'Accept': accept || 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      signal: ctrl.signal, redirect: 'follow',
    });
    const buf = Buffer.from(await r.arrayBuffer());
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    const txt = /gbk|gb2312|gb18030/.test(ct) ? new TextDecoder('gbk').decode(buf) : buf.toString('utf8');
    return { status: r.status, txt };
  } finally { clearTimeout(timer); }
}

(async () => {
  console.log('### 一、必应 site:github.com 搜真仓库');
  for (const q of ['llama.cpp site:github.com', 'site:github.com llama.cpp ggml']) {
    try {
      const { txt } = await get('https://cn.bing.com/search?q=' + encodeURIComponent(q) + '&count=10');
      const links = [...txt.matchAll(/<a[^>]+href="(https:\/\/github\.com\/[^"&]+)"/g)].map(m => m[1]);
      console.log('查询：' + q + ' 命中 github 链接 ' + links.length + ' 条');
      [...new Set(links)].slice(0, 8).forEach(u => console.log('   ' + u));
    } catch (e) { console.log('失败 ' + e.message); }
  }

  console.log('\n### 二、IT之家 RSS 单条结构');
  try {
    const { txt } = await get('https://www.ithome.com/rss/', 12000, 'application/rss+xml,text/xml,*/*');
    const items = txt.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
    console.log('条目数 ' + items.length);
    const one = items[0] || '';
    console.log('--- 第一条原文 ---');
    console.log(one.slice(0, 700));
    console.log('--- 前五条标题与时间 ---');
    items.slice(0, 5).forEach((it, i) => {
      const t = (it.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i) || [])[1] || '';
      const d = (it.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '';
      const l = (it.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '';
      console.log(`  [${i + 1}] ${d.trim()}  ${t.replace(/<[^>]+>/g, '').trim().slice(0, 40)}  ${l.trim()}`);
    });
  } catch (e) { console.log('失败 ' + e.message); }
})();
