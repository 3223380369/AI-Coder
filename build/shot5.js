// 连上界面截一张图，存成 png，方便核对界面上真正显示的内容
const http = require('http');
const fs = require('fs');

function list() {
  return new Promise((res, rej) => {
    http.get('http://127.0.0.1:9225/json/list', (r) => {
      let b = '';
      r.on('data', (d) => (b += d));
      r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}

(async () => {
  const out = process.argv[2] || 'D:/codeagent/build/shot-now.png';
  const t = await list();
  const p = t.find((x) => x.type === 'page' && /index\.html/.test(x.url));
  if (!p) { console.log('没有找到界面'); process.exit(1); }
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
  await send('Page.enable');
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log('已保存：' + out);
  process.exit(0);
})();

