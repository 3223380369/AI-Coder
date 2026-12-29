'use strict';
// 诊断必应网页版对中文问题的实际返回，确认是否比 RSS 接口靠谱。
const T = require('D:/codeagent/pc/core/research-text.js');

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
    return /gbk|gb2312/.test(ct) ? new TextDecoder('gbk').decode(b) : b.toString('utf8');
  } finally { clearTimeout(tm); }
};

const queries = ['今天适合去爬山吗', '黄金周去哪玩比较好', '写个 Node 脚本读取目录下所有文件名', '深圳天气怎么样'];

(async () => {
  for (const q of queries) {
    const url = T.bingHtmlUrl(q, 1);
    try {
      const html = await fetchText(url, 18000);
      const links = [...html.matchAll(/<h2>\s*<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].slice(0, 5);
      console.log('\n=== ' + q + '  html=' + html.length + '  匹配=' + links.length);
      links.forEach((m, i) => console.log('   ' + (i + 1) + '. ' + m[2].replace(/<[^>]+>/g, '').trim().slice(0, 46) + '  | ' + m[1].slice(0, 46)));
    } catch (e) {
      console.log('\n=== ' + q + '  失败：' + e.message);
    }
  }
})();
