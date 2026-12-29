// 真实流程验证：走 research.collect 完整链路，只开百度通道，看结果干不干净
const path = require('path');
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const research = require(P + 'core/research');
const browserSearch = require(P + 'main/browser-search');
const schema = require(P + 'core/settings-schema');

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
  research.configure({ renderPage: browserSearch.renderPage });
  const settings = Object.assign({}, schema.DEFAULTS);
  const q = process.argv[2] || '本地大模型 量化格式 怎么选 对速度影响';
  const mode = process.argv[3] || 'baidu';
  const t0 = Date.now();
  const opts = { fetchText, settings, pages: 1, maxPages: 1, budget: 20000 };
  if (mode === 'baidu') opts.sources = ['baidu'];
  const r = await research.collect(q, opts);
  console.log('用时 ' + (Date.now() - t0) + ' 毫秒，拿到 ' + (r.items || []).length + ' 条');
  (r.items || []).slice(0, 8).forEach((x, i) => {
    console.log('[' + (i + 1) + '] ' + String(x.title || '').slice(0, 50));
    console.log('     ' + String(x.url || '').slice(0, 90));
  });
  if (r.issues && r.issues.length) console.log('问题：' + r.issues.join('；').slice(0, 300));
  browserSearch.dispose();
  app.exit(0);
});
