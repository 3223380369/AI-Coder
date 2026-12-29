'use strict';
const rt = require('D:/codeagent/pc/core/research-realtime.js');

async function fetchText(url, timeout) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout || 15000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 Chrome/131.0' }, signal: ctrl.signal });
    return { status: r.status, body: await r.text() };
  } finally { clearTimeout(t); }
}

(async () => {
  for (const q of ['明天北京会下雨吗', '后天广州天气怎么样', '深圳天气怎么样', '纽约天气']) {
    console.log('\n--- ' + q + '  城市解析=' + JSON.stringify(rt.parseWeatherCity(q)) + ' 天偏移=' + rt.dayOffset(q));
    try {
      const r = await fetchText('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(rt.parseWeatherCity(q)) + '&count=1&language=zh&format=json');
      const j = JSON.parse(r.body);
      console.log('   geocoding HTTP ' + r.status + ' 命中=' + ((j.results || [])[0] || {}).name);
    } catch (e) { console.log('   geocoding 失败：' + e.message); }
  }
  const r2 = await fetchText('https://api.github.com/search/repositories?q=llama.cpp&per_page=3');
  console.log('\nGitHub API HTTP ' + r2.status + '  ' + r2.body.slice(0, 200).replace(/\s+/g, ' '));
})();
