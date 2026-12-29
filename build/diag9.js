'use strict';
// 判断是不是网络层面劫持了搜索请求：同一查询分别打百度、360、必应，比对返回是否雷同。
const fetchText = async (u, t) => {
  const c = new AbortController();
  const tm = setTimeout(() => c.abort(), t || 15000);
  try {
    const r = await fetch(u, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36', 'Accept-Language': 'zh-CN,zh;q=0.9' },
      signal: c.signal, redirect: 'follow',
    });
    const b = Buffer.from(await r.arrayBuffer());
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    const txt = /gbk|gb2312/.test(ct) ? new TextDecoder('gbk').decode(b) : b.toString('utf8');
    return { status: r.status, finalUrl: r.url, len: txt.length, txt };
  } finally { clearTimeout(tm); }
};

const q = '爬山注意事项';
const targets = [
  ['百度', 'https://www.baidu.com/s?wd=' + encodeURIComponent(q)],
  ['360', 'https://www.so.com/s?q=' + encodeURIComponent(q)],
  ['必应HTML', 'https://cn.bing.com/search?q=' + encodeURIComponent(q)],
];

(async () => {
  for (const [name, url] of targets) {
    try {
      const r = await fetchText(url, 18000);
      const h3 = [...r.txt.matchAll(/<h3[^>]*>([\s\S]{0,400}?)<\/h3>/g)].slice(0, 4)
        .map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 40));
      console.log('\n=== ' + name + '  HTTP ' + r.status + '  最终地址=' + r.finalUrl.slice(0, 70) + '  长度=' + r.len);
      if (!h3.length) console.log('   没抓到 h3 标题，页面开头：' + r.txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160));
      h3.forEach((t, i) => console.log('   ' + (i + 1) + '. ' + t));
    } catch (e) {
      console.log('\n=== ' + name + ' 失败：' + e.message);
    }
  }
})();
