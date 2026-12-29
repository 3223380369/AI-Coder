// 先开首页拿 cookie，再搜，看 360 是不是只是拦“直接进来”的请求
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const browserSearch = require(P + 'main/browser-search');

app.commandLine.appendSwitch('disable-gpu');

const HOME = `(() => { return ['首页标题：' + document.title]; })()`;

const EXTRACT = `(() => {
  const out = [];
  out.push('页面标题：' + document.title);
  out.push('结果块数量：' + document.querySelectorAll('.res-list, #main li, li.res-list').length);
  document.querySelectorAll('h3').forEach((h, i) => { if (i < 10) out.push('H3|' + (h.textContent || '').trim().slice(0, 70)); });
  return out;
})()`;

app.whenReady().then(async () => {
  const q = encodeURIComponent(process.argv[2] || '本地大模型量化格式怎么选');
  try {
    const h = await browserSearch.renderPage('https://www.so.com/', HOME, { waitMs: 1800, timeoutMs: 20000 });
    console.log(h.join('\n'));
  } catch (e) { console.log('首页失败：' + e.message); }
  try {
    const rows = await browserSearch.renderPage('https://www.so.com/s?q=' + q, EXTRACT, { waitMs: 2600, timeoutMs: 25000 });
    rows.forEach(t => console.log(t));
  } catch (e) { console.log('搜索失败：' + e.message); }
  browserSearch.dispose();
  app.exit(0);
});
