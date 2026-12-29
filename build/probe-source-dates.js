// 核对本轮 5 条来源各自的“发布时间”到底是什么，别让界面上出现说不清的红字
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const research = require(P + 'core/research');
const browserSearch = require(P + 'main/browser-search');
const store = require(P + 'core/store');
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});

async function fetchText(url, timeout, headers) {
  const r = await fetch(url, {
    headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36' }, headers || {}),
    signal: AbortSignal.timeout(Number(timeout) || 15000),
    redirect: 'follow',
  });
  return await r.text();
}

app.whenReady().then(async () => {
  const settings = store.getSettings();
  research.configure({ renderPage: browserSearch.renderPage });
  const r = await research.collect('本地大模型量化格式怎么选，对速度影响大吗', { fetchText, settings, pages: 1, maxPages: 1, budget: 20000 });
  (r.items || []).forEach((x, i) => {
    console.log('[' + (i + 1) + '] ' + String(x.title || '').slice(0, 34) + '｜来源=' + x.source + '｜发布时间=' + (x.createdAt || '空'));
    console.log('     正文里有没有 2025-8-20 或 2025年8月20日：' + (/2025[-/年]\s*8[-/月]\s*20/.test(String((x.text || '') + (x.snippet || ''))) ? '有' : '没有'));
  });
  browserSearch.dispose();
  app.exit(0);
});
