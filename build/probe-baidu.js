// 验证：用 Electron 自带的浏览器引擎真渲染百度搜索页，能不能抽出干净结果
const { app, BrowserWindow } = require('electron');

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async () => {
  const q = process.argv[2] || '本地大模型 量化格式 怎么选';
  const win = new BrowserWindow({
    show: false, width: 1280, height: 900,
    webPreferences: { offscreen: false, images: false, javascript: true },
  });
  win.webContents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');
  const url = 'https://www.baidu.com/s?wd=' + encodeURIComponent(q);
  let html = 0;
  try {
    await win.loadURL(url);
    await new Promise(r => setTimeout(r, 2500));
    html = (await win.webContents.executeJavaScript('document.documentElement.outerHTML.length')).valueOf
      ? await win.webContents.executeJavaScript('document.documentElement.outerHTML.length') : 0;
  } catch (e) {
    console.log('加载失败：' + e.message);
    app.quit(); return;
  }
  const rows = await win.webContents.executeJavaScript(`(() => {
    const out = [];
    const seen = new Set();
    document.querySelectorAll('div.result, div.c-container, div.result-op').forEach(el => {
      const a = el.querySelector('h3 a') || el.querySelector('a[href]');
      if (!a) return;
      const title = String(a.innerText || '').replace(/\\s+/g, ' ').trim();
      const href = a.href || '';
      if (!title || !href || seen.has(href)) return;
      seen.add(href);
      const sn = String(el.innerText || '').replace(/\\s+/g, ' ').replace(title, '').trim().slice(0, 140);
      out.push({ title, url: href, snippet: sn });
    });
    return { count: out.length, pageTitle: document.title, rows: out.slice(0, 8) };
  })()`);
  console.log(JSON.stringify({ urlLen: html, ...rows }, null, 1));
  app.quit();
});
