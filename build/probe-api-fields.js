// 看清 CSDN 与掘金接口的真实字段名，避免照猜写解析
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const q = '本地大模型 量化格式';

async function j(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  return await r.json();
}

(async () => {
  const e = encodeURIComponent(q);
  const a = await j('https://so.csdn.net/api/v3/search?q=' + e + '&t=blog&p=1');
  const a1 = (a.result_vos || [])[0] || {};
  console.log('CSDN 顶层键：' + Object.keys(a).join(','));
  console.log('CSDN 首条键：' + Object.keys(a1).join(','));
  console.log('CSDN 首条：' + JSON.stringify({ title: a1.title, url: a1.url, description: a1.description, create_time: a1.create_time }).slice(0, 300));

  const b = await j('https://api.juejin.cn/search_api/v1/search?query=' + e + '&id_type=0&cursor=0&limit=20&search_type=0&sort_type=0');
  const b0 = (b.data || [])[0] || {};
  console.log('掘金顶层键：' + Object.keys(b).join(','));
  console.log('掘金首条键：' + Object.keys(b0).join(','));
  const rm = b0.result_model || {};
  console.log('掘金首条：' + JSON.stringify({ title: rm.article_info && rm.article_info.title, id: rm.article_info && rm.article_info.article_id, brief: String((rm.article_info || {}).brief_content || '').slice(0, 60) }).slice(0, 300));
})();
