// 多场景对照：原句 vs 只取第一个分句，看必应是不是普遍存在“逗号后整批跑题”
const app = require('electron').app;
const { BrowserWindow } = require('electron');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed', () => {});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const pairs = [
  ['深圳今天的金价是多少，要给出引用来源', '深圳今天的金价是多少'],
  ['Qwen3.5 和 Llama 哪个更适合 16G 内存的电脑，主要用来写代码', 'Qwen3.5 和 Llama 哪个更适合 16G 内存的电脑'],
  ['怎么用 ffmpeg 把视频转成 gif，要保证画质', '怎么用 ffmpeg 把视频转成 gif'],
];

app.whenReady().then(async () => {
  for (const [a, b] of pairs) {
    for (const q of [a, b]) {
      const w = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { images: false, sandbox: true, contextIsolation: true } });
      try { w.webContents.setUserAgent(UA); } catch (_) {}
      try {
        await w.loadURL('https://www.bing.com/search?q=' + encodeURIComponent(q) + '&setlang=en&cc=us');
        await sleep(2500);
        const r = await w.webContents.executeJavaScript(`(() => {
          const out = [];
          document.querySelectorAll('li.b_algo h2').forEach((h) => { if (out.length < 2) out.push((h.textContent || '').trim().slice(0, 22)); });
          return out;
        })()`, true);
        console.log((q === a ? '[原句] ' : '[首句] ') + q + ' → ' + r.join(' ｜ '));
      } catch (e) {
        console.log((q === a ? '[原句] ' : '[首句] ') + q + ' 出错：' + e.message);
      }
      try { w.destroy(); } catch (_) {}
      await sleep(2200);
    }
  }
  app.exit(0);
});
