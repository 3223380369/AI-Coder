// 为什么要留 CAD 图纸那条：把每条的命中词打出来，看判定是不是漏了
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const research = require(P + 'core/research');
const rt = require(P + 'core/research-text');
const browserSearch = require(P + 'main/browser-search');

app.commandLine.appendSwitch('disable-gpu');

async function fetchText(url, timeout, headers) {
  const r = await fetch(url, {
    headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' }, headers || {}),
    signal: AbortSignal.timeout(Number(timeout) || 15000),
    redirect: 'follow',
  });
  return await r.text();
}

app.whenReady().then(async () => {
  const settings = require(P + 'core/store').getSettings();
  research.configure({ renderPage: browserSearch.renderPage });
  const q = process.argv[2] || '本地大模型量化格式怎么选，对速度影响大吗';
  const terms = rt.queryTerms(rt.normalizeQuery(q));
  console.log('检索词（' + terms.length + ' 个）：' + terms.join('、'));
  const r = await research.collect(q, { fetchText, settings, pages: 1, maxPages: 1, budget: 20000 });
  console.log('结果 ' + (r.items || []).length + ' 条');
  (r.items || []).forEach((x, i) => {
    const t = (String(x.title || '') + ' ' + String(x.url || '') + ' ' + String(x.snippet || '')).toLowerCase();
    const hits = terms.filter(w => t.includes(w));
    console.log('[' + (i + 1) + '] ' + String(x.title || '').slice(0, 40) + ' | 命中' + hits.length + '：' + hits.slice(0, 6).join(',') + ' | official=' + !!x.official);
  });
  browserSearch.dispose();
  app.exit(0);
});
