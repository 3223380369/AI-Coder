'use strict';
// 验证：是"中文整句"有问题，还是"中文"普遍不行——用精简短词对照。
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

const queries = ['爬山注意事项', '黄金周旅游推荐', 'node 读取目录文件名', '深圳爬山', '今天适合去爬山吗 攻略'];

(async () => {
  for (const q of queries) {
    const url = T.bingHtmlUrl(q, 1);
    try {
      const html = await fetchText(url, 18000);
      const links = [...html.matchAll(/<h2>\s*<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].slice(0, 4);
      console.log('\n=== ' + q);
      links.forEach((m, i) => console.log('   ' + (i + 1) + '. ' + m[2].replace(/<[^>]+>/g, '').trim().slice(0, 48)));
    } catch (e) { console.log('\n=== ' + q + '  失败：' + e.message); }
  }
})();
