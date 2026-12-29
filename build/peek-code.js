// 盯住当前正在生成的回答，等代码块出现实质内容后打印全文并退出
const http = require('http');

function listTargets() {
  return new Promise((resolve, reject) => {
    http.get('http://127.0.0.1:9222/json/list', (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

(async () => {
  const targets = await listTargets();
  const page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url)) || targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data !== 'string') return;
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    }
  });
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));

  const evalJs = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) return '';
    return res.result && res.result.value;
  };

  const deadline = Date.now() + 12 * 60 * 1000;
  let last = '';
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15000));
    const st = await evalJs(`(() => {
      const stop = document.querySelector('#btnStop');
      const busy = !!(stop && !stop.classList.contains('hidden'));
      const nodes = document.querySelectorAll('.msg.assistant');
      const t = nodes.length ? nodes[nodes.length - 1].innerText : '';
      return JSON.stringify({ busy, t });
    })()`);
    let o;
    try { o = JSON.parse(st); } catch { continue; }
    last = o.t || '';
    const codeStart = last.indexOf('```');
    if (codeStart >= 0 && last.length - codeStart > 120) break;
  }

  console.log(String(last).replace(/\n*复制\n*朗读\n*重试[\s\S]*$/, '').replace(/\ntokens.*$/s, '').trim());
  ws.close();
  process.exit(0);
})().catch((e) => { console.log('失败：' + e.message); process.exit(1); });
