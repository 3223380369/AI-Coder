'use strict';
// 对比三个中文入口对整句中文问题的效果：360、搜狗、必应精简词。
const T = require('D:/codeagent/pc/core/research-text.js');
const E = require('D:/codeagent/pc/core/research-engines.js');

const fetchText = async (u, t) => {
  const c = new AbortController();
  const tm = setTimeout(() => c.abort(), t || 15000);
  try {
    const r = await fetch(u, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 'Accept-Language': 'zh-CN,zh;q=0.9' },
      signal: c.signal, redirect: 'follow',
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = Buffer.from(await r.arrayBuffer());
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    return /gbk|gb2312/.test(ct) || /sogou/.test(u) ? new TextDecoder('gbk').decode(b) : b.toString('utf8');
  } finally { clearTimeout(tm); }
};

const queries = ['今天适合去爬山吗', '黄金周去哪玩比较好', '写个 Node 脚本读取目录下所有文件名'];

(async () => {
  for (const q of queries) {
    console.log('\n======== ' + q);
    // 360
    try {
      const list = await E.searchSource('so', q, 1, { fetchText, settings: {} });
      console.log('  360：' + list.length + ' 条');
      list.slice(0, 4).forEach((it, i) => console.log('    ' + (i + 1) + '. ' + String(it.title).slice(0, 44)));
    } catch (e) { console.log('  360 失败：' + e.message); }
    // 搜狗
    try {
      const html = await fetchText('https://www.sogou.com/web?query=' + encodeURIComponent(q), 15000);
      const links = [...html.matchAll(/<h3[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].slice(0, 4);
      console.log('  搜狗：html=' + html.length + ' 匹配=' + links.length + (/验证码|antispider/.test(html) ? '（触发反爬）' : ''));
      links.forEach((m, i) => console.log('    ' + (i + 1) + '. ' + m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 44)));
    } catch (e) { console.log('  搜狗失败：' + e.message); }
  }
})();
