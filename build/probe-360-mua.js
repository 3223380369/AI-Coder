// 只测手机 UA 访问 360 手机版
const app = require('electron').app;
const { BrowserWindow } = require('electron');

const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; SM-S9180) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
app.commandLine.appendSwitch('disable-gpu');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

app.whenReady().then(async () => {
  const q = process.argv[2] || '本地大模型量化格式怎么选';
  const w = new BrowserWindow({ show: false, width: 420, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
  try { w.webContents.setUserAgent(MOBILE_UA); } catch (_) {}
  try {
    await w.loadURL('https://m.so.com/s?q=' + encodeURIComponent(q));
    await sleep(3000);
    const r = await w.webContents.executeJavaScript(`(() => {
      const out = { t: document.title, n: 0, all: document.querySelectorAll('h3').length, first: [] };
      document.querySelectorAll('.r-results').forEach((el) => {
        const h = el.querySelector('h3');
        if (!h) return;
        out.n++;
        if (out.first.length < 4) out.first.push((h.textContent || '').trim().slice(0, 30));
      });
      return out;
    })()`, true);
    console.log('标题=' + r.t + '｜结果块=' + r.n + '｜h3=' + r.all + '｜' + r.first.join(' / '));
  } catch (e) {
    console.log('出错：' + e.message);
  }
  app.exit(0);
});
