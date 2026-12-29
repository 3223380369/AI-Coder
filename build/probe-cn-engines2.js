// 中文检索通道候选体检：必应中国、神马、头条，各试一次，看谁真能出结果
const app = require('electron').app;
const { BrowserWindow } = require('electron');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MUA = 'Mozilla/5.0 (Linux; Android 13; SM-S9180) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
app.commandLine.appendSwitch('disable-gpu');
// 不监听这个事件时，最后一个窗口关掉 Electron 会直接退出，循环就跑不完
app.on('window-all-closed', () => {});

const targets = [
  { name: '必应中国', url: (q) => 'https://cn.bing.com/search?q=' + encodeURIComponent(q) + '&ensearch=0', ua: UA, sel: 'li.b_algo' },
  { name: '神马', url: (q) => 'https://m.sm.cn/s?q=' + encodeURIComponent(q), ua: MUA, sel: 'div.result, .result, section' },
  { name: '头条', url: (q) => 'https://so.toutiao.com/search?keyword=' + encodeURIComponent(q), ua: UA, sel: 'div.result, .cs-view, .result-content' },
];

app.whenReady().then(async () => {
  const q = process.argv[2] || '本地大模型量化格式怎么选';
  for (const t of targets) {
    const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
    try { w.webContents.setUserAgent(t.ua); } catch (_) {}
    try {
      await w.loadURL(t.url(q));
      await sleep(3000);
      const r = await w.webContents.executeJavaScript(`(() => {
        const sel = ${JSON.stringify(t.sel)};
        const out = { t: document.title, h3: document.querySelectorAll('h3').length, n: 0, first: [] };
        document.querySelectorAll(sel).forEach((el) => {
          const h = el.querySelector('h3, h2, .title, .c-title');
          if (!h) return;
          out.n++;
          if (out.first.length < 4) out.first.push((h.textContent || '').trim().slice(0, 30));
        });
        return out;
      })()`, true);
      console.log(t.name + '｜标题=' + String(r.t).slice(0, 24) + '｜h3=' + r.h3 + '｜命中=' + r.n + '｜' + r.first.join(' / '));
    } catch (e) {
      console.log(t.name + '｜出错：' + e.message);
    }
    try { w.destroy(); } catch (_) {}
    await sleep(2000);
  }
  app.exit(0);
});
