// 定位必应中文跑题的真正原因：逗号？无空格？还是疑问尾巴
const app = require('electron').app;
const { BrowserWindow } = require('electron');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const queries = [
  '本地大模型量化格式怎么选，对速度影响大吗',
  '本地大模型量化格式 对速度影响',
  '本地大模型量化格式怎么选',
  '本地大模型 量化格式 怎么选',
];

app.whenReady().then(async () => {
  for (const q of queries) {
    const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
    try { w.webContents.setUserAgent(UA); } catch (_) {}
    try {
      await w.loadURL('https://www.bing.com/search?q=' + encodeURIComponent(q) + '&setlang=en&cc=us');
      await sleep(2600);
      const r = await w.webContents.executeJavaScript(`(() => {
        const out = [];
        document.querySelectorAll('li.b_algo h2').forEach((h) => { if (out.length < 3) out.push((h.textContent || '').trim().slice(0, 24)); });
        return out;
      })()`, true);
      console.log('「' + q + '」→ ' + r.join(' ｜ '));
    } catch (e) {
      console.log('「' + q + '」出错：' + e.message);
    }
    try { w.destroy(); } catch (_) {}
    await sleep(2200);
  }
  app.exit(0);
});
