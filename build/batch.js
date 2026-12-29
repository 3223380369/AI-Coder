// 在 AI码匠 真实界面里逐条提问，抓每一条的真实回答文字并截图
// 用法：node batch.js "问题一|问题二|问题三"
// 关键：发送前先记下已有的助手消息条数，只抓“这一轮新增的那一条”，
// 否则会抓到上一题的旧消息，看起来像“这一题没回答”。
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
  const qs = String(process.argv[2] || '').split('|').map((s) => s.trim()).filter(Boolean);
  if (!qs.length) { console.log('没有问题'); process.exit(1); }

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
    if (res.exceptionDetails) return '__ERR__' + JSON.stringify(res.exceptionDetails).slice(0, 300);
    return res.result && res.result.value;
  };

  const results = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  for (let qi = 0; qi < qs.length; qi++) {
    const q = qs[qi];
    console.log(`\n########## 第 ${qi + 1} 题：${q} ##########`);

    await evalJs(`(() => { const b = document.querySelector('#btnNew'); if (b) b.click(); return 1; })()`);
    await sleep(3000);

    // 记下这一轮开始前的助手消息条数，之后只看新增的那条
    const base = Number(await evalJs(`document.querySelectorAll('.msg.assistant').length`)) || 0;
    console.log(`发送前已有助手消息 ${base} 条`);

    const typed = await evalJs(`(() => {
      const box = document.querySelector('#input');
      if (!box) return 'no-input';
      box.focus();
      box.value = ${JSON.stringify(q)};
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
      return box.value;
    })()`);
    await sleep(800);
    const clicked = await evalJs(`(() => {
      const b = document.querySelector('#btnSend');
      if (!b) return 'no-button';
      if (b.disabled) return 'disabled';
      b.click();
      return 'clicked';
    })()`);
    console.log(`写入=${typed} 发送=${clicked}`);

    const deadline = Date.now() + 8 * 60 * 1000;
    let answer = '';
    let sawText = false;
    let lastChange = Date.now();
    while (Date.now() < deadline) {
      await sleep(4000);
      const st = await evalJs(`(() => {
        const stop = document.querySelector('#btnStop');
        const busy = !!(stop && !stop.classList.contains('hidden'));
        const nodes = document.querySelectorAll('.msg.assistant');
        const node = nodes.length > ${base} ? nodes[${base}] : nodes[nodes.length - 1];
        const txt = node ? (node.innerText || '') : '';
        return JSON.stringify({ busy, count: nodes.length, txt });
      })()`);
      let o;
      try { o = JSON.parse(st); } catch { continue; }
      if (o.txt && o.txt !== answer) { answer = o.txt; sawText = true; lastChange = Date.now(); }
      // 不再“忙”、且文字已经 40 秒没变化，才认为这一轮结束
      if (!o.busy && sawText && Date.now() - lastChange > 40000) break;
      if (!o.busy && !sawText && Date.now() - lastChange > 60000) break;
    }

    const clean = String(answer)
      .replace(/\n*复制\n*朗读\n*重试[\s\S]*$/, '')
      .replace(/\ntokens.*$/s, '')
      .trim();
    console.log('----- 界面上看到的回答 -----');
    console.log(clean || '（没有抓到文字）');
    console.log('----------------------------');
    results.push({ q, a: clean });

    try {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(`D:/codeagent/build/shot-${qi + 1}.png`, Buffer.from(shot.data, 'base64'));
      console.log(`截图：D:/codeagent/build/shot-${qi + 1}.png`);
    } catch (e) { console.log('截图失败'); }
  }

  fs.writeFileSync('D:/codeagent/build/ask-results.json', JSON.stringify(results, null, 2), 'utf8');
  console.log('\n全部完成，结果已写入 ask-results.json');
  ws.close();
  process.exit(0);
})().catch((e) => { console.log('失败：' + e.message); process.exit(1); });
