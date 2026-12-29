// 第二版验证：只取正文结果、标题从 h3 拿，并把百度跳转链解析成真实地址
const { app, BrowserWindow } = require('electron');

async function resolveLink(u) {
  try {
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'Mozilla/5.0 Chrome/131' } });
    const loc = r.headers.get('location');
    if (loc && /^https?:/i.test(loc)) return loc;
    return u;
  } catch (_) { return u; }
}

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async () => {
  const q = process.argv[2] || '本地大模型 量化格式 怎么选';
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { images: false } });
  win.webContents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');
  await win.loadURL('https://www.baidu.com/s?wd=' + encodeURIComponent(q));
  await new Promise(r => setTimeout(r, 2000));
  const raw = await win.webContents.executeJavaScript(`(() => {
    const out = [];
    document.querySelectorAll('#content_left > div').forEach(el => {
      const cls = String(el.className || '');
      if (/result-op|ad-|left-block/.test(cls)) return;
      const a = el.querySelector('h3 a');
      if (!a) return;
      const title = String(a.innerText || '').replace(/\\s+/g, ' ').trim();
      const href = a.href || '';
      if (!title || !href) return;
      const ab = el.querySelector('.c-abstract, [class*="content-right"], .c-span-last');
      let sn = String((ab && ab.innerText) || el.innerText || '').replace(/\\s+/g, ' ').trim();
      sn = sn.replace(title, '').trim().slice(0, 200);
      out.push({ title, url: href, snippet: sn });
    });
    return out.slice(0, 10);
  })()`);
  const rows = [];
  for (const r of raw) rows.push(Object.assign({}, r, { real: await resolveLink(r.url) }));
  console.log(JSON.stringify(rows, null, 1));
  app.quit();
});
