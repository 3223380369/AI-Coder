// 试手机版 360 和搜狗，看有没有能稳定出结果的中文通道
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const browserSearch = require(P + 'main/browser-search');

app.commandLine.appendSwitch('disable-gpu');

const EXTRACT = `(() => {
  const out = [];
  out.push('标题：' + document.title + ' | 地址：' + location.href.slice(0, 60));
  out.push('结果块：' + document.querySelectorAll('.res-list, .result, #main li, .vrwrap, .result-item').length);
  document.querySelectorAll('h3, .res-title, .vr-title').forEach((h, i) => { if (i < 8) out.push('  条' + (i + 1) + '：' + (h.textContent || '').trim().slice(0, 60)); });
  return out;
})()`;

app.whenReady().then(async () => {
  const raw = process.argv[2] || '本地大模型量化格式怎么选';
  const q = encodeURIComponent(raw);
  const targets = [
    ['手机版360', 'https://m.so.com/s?q=' + q],
    ['搜狗', 'https://www.sogou.com/web?query=' + q],
    ['必应中国', 'https://cn.bing.com/search?q=' + q],
  ];
  for (const [name, url] of targets) {
    try {
      const rows = await browserSearch.renderPage(url, EXTRACT, { waitMs: 2600, timeoutMs: 25000 });
      console.log('==== ' + name + ' ====');
      rows.forEach(t => console.log(t));
    } catch (e) { console.log('==== ' + name + ' ==== 失败：' + e.message); }
  }
  browserSearch.dispose();
  app.exit(0);
});
