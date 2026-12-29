// 摸清手机版 360 搜索页的结构，为正式抽取做准备
const app = require('electron').app;
const P = 'D:/codeagent/pc/';
const browserSearch = require(P + 'main/browser-search');

app.commandLine.appendSwitch('disable-gpu');

const EXTRACT = `(() => {
  const out = [];
  out.push('标题：' + document.title);
  // 找疑似结果条目：带 h3 的最内层容器
  const h3s = [...document.querySelectorAll('h3')];
  out.push('h3 总数：' + h3s.length);
  h3s.slice(0, 8).forEach((h, i) => {
    let box = h;
    for (let k = 0; k < 3 && box.parentElement; k++) box = box.parentElement;
    const a = h.querySelector('a') || h.closest('a') || (box.querySelector('a'));
    out.push('  条' + (i + 1) + '｜容器=' + (box.tagName + '.' + String(box.className || '').split(' ').slice(0, 3).join('.')) + '｜标题=' + (h.textContent || '').trim().slice(0, 40));
    out.push('        链接=' + (a ? a.href.slice(0, 90) : '无'));
  });
  // 看看有没有 rel 属性或 data 属性标明是跳转
  const sample = document.querySelector('#main, .main, .result') || document.body;
  out.push('主容器类名：' + String(sample.className || '').slice(0, 60));
  return out;
})()`;

app.whenReady().then(async () => {
  const q = encodeURIComponent(process.argv[2] || '本地大模型量化格式怎么选');
  try {
    const rows = await browserSearch.renderPage('https://m.so.com/s?q=' + q, EXTRACT, { waitMs: 2600, timeoutMs: 25000 });
    rows.forEach(t => console.log(t));
  } catch (e) { console.log('失败：' + e.message); }
  browserSearch.dispose();
  app.exit(0);
});
