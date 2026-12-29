// 对照实验：必应的市场参数到底哪个对中文问句更准
const app = require('electron').app;
const { BrowserWindow } = require('electron');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const q = process.argv[2] || '本地大模型 量化格式 怎么选';
const urls = [
  ['现在这样：www 英文市场', 'https://www.bing.com/search?q=' + encodeURIComponent(q) + '&setlang=en&cc=us'],
  ['中文市场 mkt', 'https://www.bing.com/search?q=' + encodeURIComponent(q) + '&mkt=zh-CN'],
  ['中国站 cn.bing', 'https://cn.bing.com/search?q=' + encodeURIComponent(q) + '&mkt=zh-CN'],
];

app.whenReady().then(async () => {
  for (const [name, url] of urls) {
    const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
    try { w.webContents.setUserAgent(UA); } catch (_) {}
    try {
      await w.loadURL(url);
      await sleep(2600);
      const r = await w.webContents.executeJavaScript(`(() => {
        const out = { n: 0, first: [] };
        document.querySelectorAll('li.b_algo').forEach((el) => {
          out.n++;
          const h = el.querySelector('h2');
          if (h && out.first.length < 3) out.first.push((h.textContent || '').trim().slice(0, 26));
        });
        return out;
      })()`, true);
      console.log('[' + name + '] 条数=' + r.n + '｜' + r.first.join(' ｜ '));
    } catch (e) {
      console.log('[' + name + '] 出错：' + e.message);
    }
    try { w.destroy(); } catch (_) {}
    await sleep(2200);
  }
  app.exit(0);
});
