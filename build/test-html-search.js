(async () => {
  const q = encodeURIComponent('本地大模型 量化格式 速度');
  const tries = [
    ['百度', 'https://www.baidu.com/s?wd=' + q],
    ['必应网页', 'https://cn.bing.com/search?q=' + q + '&ensearch=0'],
    ['搜狗', 'https://www.sogou.com/web?query=' + q],
  ];
  for (const [name, url] of tries) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'zh-CN,zh;q=0.9' }, signal: AbortSignal.timeout(12000), redirect: 'follow' });
      const t = await r.text();
      const titles = [...t.matchAll(/<h3[^>]*>([\s\S]{0,300}?)<\/h3>/g)].map(m => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 4);
      console.log(name + '：状态 ' + r.status + '，长度 ' + t.length + '，标题数 ' + titles.length + (titles.length ? '，例：' + titles.join(' ‖ ') : ''));
    } catch (e) {
      console.log(name + '：失败 ' + String(e && e.message || e).slice(0, 80));
    }
  }
})();
