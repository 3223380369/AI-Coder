// 连指定调试端口的页面，执行一段 JS 或截图。用法：node cdp-port.js <端口> eval "<表达式>" | node cdp-port.js <端口> shot <输出路径>
const http = require('http');
const fs = require('fs');

const port = Number(process.argv[2] || 9222);
const mode = process.argv[3] || 'eval';
const arg = process.argv[4] || 'document.title';

function list() {
  return new Promise((res, rej) => {
    http.get('http://127.0.0.1:' + port + '/json/list', (r) => {
      let b = '';
      r.on('data', (d) => (b += d));
      r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}

(async () => {
  const t = await list();
  const p = t.find((x) => x.type === 'page' && /index\.html/.test(x.url)) || t.find((x) => x.type === 'page');
  if (!p) { console.log('没有找到页面'); process.exit(1); }
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  const send = (m, pa = {}) => new Promise((res, rej) => {
    const i = ++id;
    pend.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method: m, params: pa }));
  });
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data !== 'string') return;
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) {
      const q = pend.get(m.id);
      pend.delete(m.id);
      if (m.error) q.rej(new Error(JSON.stringify(m.error))); else q.res(m.result);
    }
  });
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  if (mode === 'shot') {
    await send('Page.enable');
    const s = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(arg, Buffer.from(s.data, 'base64'));
    console.log('已保存：' + arg);
  } else {
    const r = await send('Runtime.evaluate', { expression: arg, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) console.log('页面报错：' + JSON.stringify(r.exceptionDetails).slice(0, 600));
    else {
      const v = r.result && r.result.value;
      console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));
    }
  }
  process.exit(0);
})().catch((e) => { console.log('失败：' + e.message); process.exit(1); });
