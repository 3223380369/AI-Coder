// 用用户真实设置跑一遍，看实际动了哪些通道（重点是百度到底有没有被补上）
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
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
  // 走程序真正用的那套设置（含旧配置迁移），别自己拿 DEFAULTS 拼，否则测不到新通道
  const settings = require(P + 'core/store').getSettings();
  research.configure({ renderPage: browserSearch.renderPage });
  const q = process.argv[2] || '本地大模型量化格式怎么选，对速度影响大吗';
  const t0 = Date.now();
  const r = await research.collect(q, { fetchText, settings, pages: 1, maxPages: 1, budget: 20000 });
  console.log('用时 ' + (Date.now() - t0) + ' 毫秒，结果 ' + (r.items || []).length + ' 条');
  console.log('通道明细：');
  Object.keys(r.ledger.sources || {}).forEach(k => {
    const s = r.ledger.sources[k];
    console.log('  ' + k + ' 成功=' + s.ok + ' 条数=' + s.count + ' 错误=' + (s.error || '无'));
  });
  (r.items || []).slice(0, 6).forEach((x, i) => console.log('  [' + (i + 1) + '] ' + String(x.title || '').slice(0, 44) + ' | ' + String(x.url || '').slice(0, 60)));
  if (r.issues && r.issues.length) console.log('问题：' + r.issues.join('；').slice(0, 260));
  browserSearch.dispose();
  app.exit(0);
});

