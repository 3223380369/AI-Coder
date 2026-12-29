// 在 AI码匠 真实界面里问一句话，然后持续观察界面上的回答
// 用法：node ask.js "中文问题" [观察秒数]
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
  const question = process.argv[2];
  const watchSec = Number(process.argv[3] || 120);
  if (!question) { console.log('缺少问题'); process.exit(1); }

  const targets = await listTargets();
  const page = targets.find((t) => t.type === 'page' && /index\.html/.test(t.url)) || targets.find((t) => t.type === 'page');
  if (!page) { console.log('没有找到页面'); process.exit(1); }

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
    const res = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true, userGesture: true,
    });
    if (res.exceptionDetails) return { error: JSON.stringify(res.exceptionDetails).slice(0, 500) };
    return res.result && res.result.value;
  };

  // 1. 把问题写进输入框并触发框架绑定的事件
  const typed = await evalJs(`(() => {
    const box = document.querySelector('#input');
    if (!box) return 'no-input';
    box.focus();
    box.value = ${JSON.stringify(question)};
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.dispatchEvent(new Event('change', { bubbles: true }));
    return box.value;
  })()`);
  console.log('写入输入框：' + typed);

  // 2. 点发送
  const clicked = await evalJs(`(() => {
    const btn = document.querySelector('#btnSend');
    if (!btn) return 'no-button';
    if (btn.disabled) return 'button-disabled';
    btn.click();
    return 'clicked';
  })()`);
  console.log('发送按钮：' + clicked);

  // 3. 持续观察界面文字变化
  let last = '';
  const rounds = Math.ceil(watchSec / 5);
  for (let i = 1; i <= rounds; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const state = await evalJs(`(() => {
      const stop = document.querySelector('#btnStop');
      const busy = stop && !stop.classList.contains('hidden');
      const body = document.body.innerText || '';
      const pill = document.querySelector('#modelPill');
      return JSON.stringify({ busy: !!busy, pill: pill ? pill.innerText.trim() : '', text: body.slice(-2600) });
    })()`);
    let obj;
    try { obj = JSON.parse(state); } catch { console.log('读取失败'); continue; }
    const changed = obj.text !== last;
    if (changed) {
      last = obj.text;
      console.log(`\n===== 第 ${i * 5} 秒 | 忙碌=${obj.busy} | 模型=${obj.pill} =====`);
      console.log(obj.text.slice(-1200));
    }
    if (!obj.busy && i > 2 && changed) {
      console.log('\n===== 观察结束：忙碌标记已消失 =====');
      break;
    }
  }
  ws.close();
  process.exit(0);
})().catch((e) => { console.log('失败：' + e.message); process.exit(1); });
