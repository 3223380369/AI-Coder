(async () => {
  const q = encodeURIComponent('本地大模型 量化格式 选择');
  const rss = 'https://www.bing.com/search?q=' + q + '&format=rss&count=10';
  const r = await fetch(rss, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', Accept: 'application/rss+xml,application/xml,text/xml' }, signal: AbortSignal.timeout(15000) });
  const t = await r.text();
  console.log('状态码=' + r.status + '，长度=' + t.length);
  const titles = [...t.matchAll(/<title>([\s\S]*?)<\/title>/g)].map(m => m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim()).slice(0, 6);
  console.log('标题：' + titles.join(' ‖ '));
  const links = [...t.matchAll(/<link>([\s\S]*?)<\/link>/g)].map(m => m[1].trim()).slice(0, 6);
  console.log('链接：' + links.join(' ‖ '));
})();
