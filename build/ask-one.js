// 问一个问题，一直等到这一轮彻底结束（可跨十几分钟），把最终回答打印出来
// 用法：node ask-one.js "问题" [最多等分钟数]
const http = require('http');
const fs = require('fs');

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
  const q = String(process.argv[2] || '').trim();
  const maxMin = Number(process.argv[3] || 22);
  if (!q) { console.log('没有给问题'); process.exit(1); }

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
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (res.exceptionDetails) return '__ERR__';
    return res.result && res.result.value;
  };

  console.log('设置页新入口是否存在：' + await evalJs(`!!document.querySelector('#setChatIdleTimeoutMin')`));

  await evalJs(`(() => { const b = document.querySelector('#btnNew'); if (b) b.click(); return 1; })()`);
  await new Promise((r) => setTimeout(r, 2500));
  await evalJs(`(() => {
    const box = document.querySelector('#input');
    box.focus(); box.value = ${JSON.stringify(q)};
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new Event('change', { bubbles: true }));
    return box.value;
  })()`);
  await new Promise((r) => setTimeout(r, 600));
  console.log('发送：' + await evalJs(`(() => { const b = document.querySelector('#btnSend'); if (!b) return '找不到发送键'; if (b.disabled) return '发送键不可点'; b.click(); return '已发出'; })()`));

  const deadline = Date.now() + maxMin * 60 * 1000;
  let lastTxt = '';
  let idleRounds = 0;
  let sawBusy = false;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 8000));
    const st = await evalJs(`(() => {
      const stop = document.querySelector('#btnStop');
      const busy = !!(stop && !stop.classList.contains('hidden'));
      const nodes = document.querySelectorAll('.msg.assistant');
      const t = nodes.length ? nodes[nodes.length - 1].innerText : '';
      return JSON.stringify({ busy, t });
    })()`);
    let o;
    try { o = JSON.parse(st); } catch { continue; }
    if (o.busy) { sawBusy = true; idleRounds = 0; lastTxt = o.t || lastTxt; continue; }
    if (sawBusy) {
      lastTxt = o.t || lastTxt;
      idleRounds++;
      if (idleRounds >= 2) break;
    } else if (o.t) {
      lastTxt = o.t;
    }
  }

  console.log('========== 界面最终回答 ==========');
  console.log(String(lastTxt).replace(/\n*复制\n*朗读\n*重试[\s\S]*$/, '').replace(/\ntokens.*$/s, '').trim());
  console.log('=================================');
  try {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('D:/codeagent/build/shot-final.png', Buffer.from(shot.data, 'base64'));
    console.log('截图：D:/codeagent/build/shot-final.png');
  } catch (e) {}
  ws.close();
  process.exit(0);
})().catch((e) => { console.log('失败：' + e.message); process.exit(1); });
