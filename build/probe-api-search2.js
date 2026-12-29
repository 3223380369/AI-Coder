// 继续找稳定通道：静态抓必应/360，掘金接口，博客园站内搜索
const q = process.argv[2] || '本地大模型 量化格式';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function get(name, url, opt) {
  const o = opt || {};
  const t0 = Date.now();
  try {
    const r = await fetch(url, {
      method: o.method || 'GET',
      headers: Object.assign({ 'User-Agent': UA, Accept: o.accept || 'text/html' }, o.headers || {}),
      body: o.body,
      signal: AbortSignal.timeout(o.timeout || 15000),
      redirect: 'follow',
    });
    const text = await r.text();
    console.log(name + '｜状态=' + r.status + '｜' + (Date.now() - t0) + '毫秒｜长度=' + text.length);
    return text;
  } catch (e) {
    console.log(name + '｜失败=' + String(e.message || e).slice(0, 70) + '｜' + (Date.now() - t0) + '毫秒');
    return null;
  }
}

function titles(html, re, n) {
  const out = [];
  let m;
  const r = new RegExp(re, 'g');
  while ((m = r.exec(html)) && out.length < (n || 4)) {
    const t = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (t.length > 6) out.push(t.slice(0, 40));
  }
  return out;
}

(async () => {
  const e = encodeURIComponent(q);
  console.log('查询：' + q);

  const bing = await get('必应静态(cn)', 'https://cn.bing.com/search?q=' + e);
  if (bing) console.log('   ' + titles(bing, '<h2[^>]*>\\s*<a[^>]*>([^<]{6,80})</a>', 4).join(' ｜ '));

  const so = await get('360静态(www)', 'https://www.so.com/s?q=' + e);
  if (so) console.log('   ' + titles(so, '<h3[^>]*>\\s*<a[^>]*>([^<]{6,80})</a>', 4).join(' ｜ '));

  const juejin = await get('掘金接口', 'https://api.juejin.cn/search_api/v1/search?query=' + e + '&id_type=0&cursor=0&limit=20&search_type=0&sort_type=0', { accept: 'application/json' });
  if (juejin) {
    try {
      const j = JSON.parse(juejin);
      const list = (j.data || []).map(x => x.result_model && x.result_model.article_info && x.result_model.article_info.title).filter(Boolean);
      console.log('   条数=' + list.length + '｜' + list.slice(0, 3).join(' ｜ '));
    } catch (_) { console.log('   不是 JSON：' + juejin.slice(0, 80)); }
  }

  const cnblogs = await get('博客园站内', 'https://zzk.cnblogs.com/s?w=' + e, { accept: 'text/html' });
  if (cnblogs) console.log('   ' + titles(cnblogs, '<a[^>]*class="titlelnk"[^>]*>([^<]{6,80})</a>', 4).join(' ｜ '));
})();
