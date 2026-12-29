// 摸清神马搜索（m.sm.cn）结果页结构
const app = require('electron').app;
const { BrowserWindow } = require('electron');
const MUA = 'Mozilla/5.0 (Linux; Android 13; SM-S9180) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

app.whenReady().then(async () => {
  const q = process.argv[2] || '本地大模型量化格式怎么选';
  const w = new BrowserWindow({ show: false, width: 420, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
  try { w.webContents.setUserAgent(MUA); } catch (_) {}
  await w.loadURL('https://m.sm.cn/s?q=' + encodeURIComponent(q));
  await sleep(3200);
  const lines = await w.webContents.executeJavaScript(`(() => {
    const out = [];
    out.push('标题：' + document.title);
    // 找所有 h2/h3 或带链接的标题块
    const heads = [...document.querySelectorAll('h2, h3, .c-title, .result-title, .title')];
    out.push('标题节点数：' + heads.length);
    heads.slice(0, 10).forEach((h, i) => {
      let box = h;
      for (let k = 0; k < 3 && box.parentElement; k++) box = box.parentElement;
      const a = h.querySelector('a') || h.closest('a') || box.querySelector('a');
      out.push('  ' + (i + 1) + '｜' + (h.tagName) + '｜容器=' + box.tagName + '.' + String(box.className || '').slice(0, 40) + '｜' + (h.textContent || '').trim().slice(0, 34));
      out.push('      链接=' + (a ? String(a.href).slice(0, 100) : '无'));
    });
    out.push('body 前 300 字：' + (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 300));
    return out;
  })()`, true);
  lines.forEach(t => console.log(t));
  app.exit(0);
});
