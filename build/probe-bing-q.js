// 必应中文分词跑题，试几种查询写法看哪种能对上题；顺带试 Mojeek
const app = require('electron').app;
const { BrowserWindow } = require('electron');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const queries = [
  '本地大模型 量化格式 怎么选',
  '大模型 量化格式 GGUF Q4_K_M 区别',
  '"量化格式" 大模型 显存 速度',
];

app.whenReady().then(async () => {
  for (const q of queries) {
    const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
    try { w.webContents.setUserAgent(UA); } catch (_) {}
    try {
      await w.loadURL('https://cn.bing.com/search?q=' + encodeURIComponent(q) + '&mkt=zh-CN');
      await sleep(2600);
      const r = await w.webContents.executeJavaScript(`(() => {
        const out = { t: document.title, first: [] };
        document.querySelectorAll('li.b_algo').forEach((el) => {
          if (out.first.length >= 4) return;
          const h = el.querySelector('h2');
          if (h) out.first.push((h.textContent || '').trim().slice(0, 28));
        });
        return out;
      })()`, true);
      console.log('查询「' + q + '」→ ' + r.first.join(' ｜ '));
    } catch (e) {
      console.log('查询「' + q + '」出错：' + e.message);
    }
    try { w.destroy(); } catch (_) {}
    await sleep(2500);
  }

  // Mojeek：独立索引，中文支持一般，但看有没有结果
  const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
  try { w.webContents.setUserAgent(UA); } catch (_) {}
  try {
    await w.loadURL('https://www.mojeek.com/search?q=' + encodeURIComponent('大模型 量化 GGUF Q4_K_M'));
    await sleep(2600);
    const r = await w.webContents.executeJavaScript(`(() => {
      const out = { t: document.title, first: [], n: document.querySelectorAll('ul.results-standard li').length };
      document.querySelectorAll('ul.results-standard li h2').forEach((h) => { if (out.first.length < 4) out.first.push((h.textContent || '').trim().slice(0, 30)); });
      return out;
    })()`, true);
    console.log('Mojeek｜标题=' + String(r.t).slice(0, 30) + '｜条数=' + r.n + '｜' + r.first.join(' ｜ '));
  } catch (e) {
    console.log('Mojeek 出错：' + e.message);
  }
  app.exit(0);
});
