// 用程序自带的隐藏窗口真渲染 360 搜索页，看它到底给不给对口结果
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const browserSearch = require(P + 'main/browser-search');

app.commandLine.appendSwitch('disable-gpu');

const EXTRACT = `(() => {
  const out = [];
  out.push('页面标题：' + document.title);
  out.push('结果块数量：' + document.querySelectorAll('.res-list, #main li').length);
  document.querySelectorAll('h3').forEach((h, i) => { if (i < 12) out.push('H3|' + (h.textContent || '').trim().slice(0, 70)); });
  const as = [...document.querySelectorAll('a')].filter(a => /^https?:/.test(a.href) && (a.textContent || '').trim().length > 6);
  as.slice(0, 10).forEach(a => out.push('A|' + (a.textContent || '').trim().slice(0, 40) + ' <- ' + a.href.slice(0, 80)));
  return out;
})()`;

app.whenReady().then(async () => {
  const q = encodeURIComponent(process.argv[2] || '本地大模型量化格式怎么选');
  for (const url of ['https://www.so.com/s?q=' + q]) {
    try {
      const rows = await browserSearch.renderPage(url, EXTRACT, { waitMs: 2200, timeoutMs: 25000 });
      rows.forEach(t => console.log(t));
    } catch (e) {
      console.log('失败：' + e.message);
    }
  }
  browserSearch.dispose();
  app.exit(0);
});
