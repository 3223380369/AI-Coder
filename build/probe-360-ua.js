// 试探：360 手机版在桌面 UA 下报“访问异常页面”，换手机 UA 是否正常
const app = require('electron').app;
const { BrowserWindow } = require('electron');

const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; SM-S9180) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

app.commandLine.appendSwitch('disable-gpu');

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function tryOne(ua, q) {
  const w = new BrowserWindow({ show: false, width: 420, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
  try { w.webContents.setUserAgent(ua); } catch (_) {}
  try {
    await w.loadURL('https://m.so.com/s?q=' + encodeURIComponent(q));
    await sleep(2600);
    const title = String(w.webContents.getTitle() || '');
    const rows = await w.webContents.executeJavaScript(`(() => {
      const out = { t: document.title, n: 0, first: [] };
      document.querySelectorAll('.r-results').forEach((el, i) => {
        const h = el.querySelector('h3');
        if (!h) return;
        out.n++;
        if (out.first.length < 3) out.first.push((h.textContent || '').trim().slice(0, 34));
      });
      out.all = document.querySelectorAll('h3').length;
      return out;
    })()`, true);
    console.log((ua === MOBILE_UA ? '手机 UA' : '桌面 UA') + '｜标题=' + title + '｜结果块=' + rows.n + '｜h3=' + rows.all + '｜' + rows.first.join(' / '));
  } catch (e) {
    console.log((ua === MOBILE_UA ? '手机 UA' : '桌面 UA') + '｜出错：' + e.message);
  } finally {
    try { w.destroy(); } catch (_) {}
  }
}

app.whenReady().then(async () => {
  const q = process.argv[2] || '本地大模型量化格式怎么选';
  await tryOne(DESKTOP_UA, q);
  await sleep(2500);
  await tryOne(MOBILE_UA, q);
  app.exit(0);
});
