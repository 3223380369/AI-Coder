// 连上正在运行的 AI码匠 界面，把一段表达式在页面里执行（支持 async / await）
// 用法：node probe-all.js <表达式文件>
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
  const expr = fs.readFileSync(process.argv[2], 'utf8');
  const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (res.exceptionDetails) {
    console.log('页面报错：' + JSON.stringify(res.exceptionDetails).slice(0, 1500));
  } else {
    const v = res.result && res.result.value;
    console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 1));
  }
  ws.close();
  process.exit(0);
})().catch((e) => { console.log('失败：' + e.message); process.exit(1); });

