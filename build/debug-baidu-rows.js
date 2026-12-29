// 看百度页面到底抽出多少条、每条因为什么被丢掉
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const bs = require(P + 'core/browser-search');
const mainBs = require(P + 'main/browser-search');

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async () => {
  const q = process.argv[2] || '本地大模型 量化格式 怎么选 对速度影响';
  const rows = await mainBs.renderPage(bs.baiduUrl(q, 1), bs.BAIDU_EXTRACT_SCRIPT, { timeoutMs: 20000, waitMs: 1200 });
  console.log('页面抽出 ' + rows.length + ' 条：');
  rows.forEach((r, i) => console.log('  ' + (i + 1) + '. ' + String(r.title).slice(0, 46) + ' | ' + String(r.snippet || '').slice(0, 40)));
  const kept = bs.normalizeRows(rows, q);
  console.log('整理后留下 ' + kept.length + ' 条');
  const keptTitles = new Set(kept.map(x => x.title));
  rows.forEach(r => { if (!keptTitles.has(String(r.title).replace(/\s+/g, ' ').trim())) console.log('  被丢掉：' + String(r.title).slice(0, 50)); });
  mainBs.dispose();
  app.exit(0);
});
