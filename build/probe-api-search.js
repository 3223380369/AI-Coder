// 找稳定的中文检索接口：公共 SearXNG 实例 + CSDN 站内搜索
const q = process.argv[2] || '本地大模型 量化格式';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function probe(name, url, opt) {
  const o = opt || {};
  const t0 = Date.now();
  try {
    const r = await fetch(url, {
      headers: Object.assign({ 'User-Agent': UA, Accept: o.accept || 'text/html,application/json' }, o.headers || {}),
      signal: AbortSignal.timeout(o.timeout || 12000),
      redirect: 'follow',
    });
    const text = await r.text();
    console.log(name + '｜状态=' + r.status + '｜' + (Date.now() - t0) + '毫秒｜长度=' + text.length + '｜样本=' + text.replace(/\s+/g, ' ').slice(0, 90));
    return text;
  } catch (e) {
    console.log(name + '｜失败=' + String(e.message || e).slice(0, 80) + '｜' + (Date.now() - t0) + '毫秒');
    return null;
  }
}

(async () => {
  const e = encodeURIComponent(q);
  console.log('查询：' + q);
  // 1. 公共 SearXNG 实例，看谁还活着、是否给 JSON
  const insts = ['https://searx.be', 'https://search.inetol.net', 'https://searxng.site', 'https://priv.au', 'https://search.bus-hit.me', 'https://opnxng.com'];
  for (const base of insts) {
    const txt = await probe('SearXNG ' + base, base + '/search?q=' + e + '&format=json', { accept: 'application/json' });
    if (txt) {
      try {
        const j = JSON.parse(txt);
        console.log('    JSON 可用，结果 ' + (j.results || []).length + ' 条；第一条：' + String((j.results || [])[0] && j.results[0].title || '').slice(0, 40));
      } catch (_) { console.log('    不是 JSON（可能需要网页解析）'); }
    }
  }
  // 2. CSDN 站内搜索接口（技术类补充通道）
  const csdn = await probe('CSDN 搜索接口', 'https://so.csdn.net/api/v3/search?q=' + e + '&t=blog&p=1', { accept: 'application/json' });
  if (csdn) {
    try {
      const j = JSON.parse(csdn);
      const list = (j.result_vos || j.data || []);
      console.log('    结果 ' + list.length + ' 条；第一条：' + String((list[0] || {}).title || '').slice(0, 44));
    } catch (_) { console.log('    不是 JSON'); }
  }
})();
