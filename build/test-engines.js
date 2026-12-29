const e = require('D:/codeagent/pc/core/research-engines');
async function fetchText(url, timeout, headers) {
  const r = await fetch(url, { headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' }, headers || {}), signal: AbortSignal.timeout(Number(timeout) || 15000), redirect: 'follow' });
  return await r.text();
}
(async () => {
  console.log('可用搜索源：' + Object.keys(e.SEARCHERS).join(', '));
  for (const name of ['bing', 'so', 'ddg']) {
    const t0 = Date.now();
    try {
      const r = await e.searchSource(name, '本地大模型 量化格式 选择', 1, { fetchText, limit: 5, timeout: 15000 });
      const list = Array.isArray(r) ? r : (r && r.results) || [];
      console.log(name + '：' + list.length + ' 条，' + (Date.now() - t0) + 'ms' + (list[0] ? '，例：' + String(list[0].title || '').slice(0, 40) : ''));
    } catch (err) {
      console.log(name + '：出错 ' + String(err && err.message || err).slice(0, 120));
    }
  }
})();


