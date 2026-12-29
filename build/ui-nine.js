'use strict';
// 专项：把上一步"点了没反应"的按钮逐个点，用"新增元素"判断到底有没有反应。
const http = require('http');
const fs = require('fs');

function getJson(url) {
  return new Promise((res, rej) => { http.get(url, r => { let s = ''; r.on('data', d => { s += d; }); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(e); } }); }).on('error', rej); });
}

(async () => {
  const list = await getJson('http://127.0.0.1:9222/json/list');
  const page = list.find(x => x.url.includes('index.html'));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  ws.addEventListener('message', m => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); } });
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  const send = (method, params) => new Promise(res => { const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
  const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return { __err: String(r.result.exceptionDetails.text || '') }; return r.result && r.result.result ? r.result.result.value : undefined; };

  const targets = ['文件', '编辑', '帮助', '模型库', '目录', '解释', '查错', '注释', '保存'];
  const out = [];
  for (const word of targets) {
    // 点之前：给所有元素打时间戳
    await evalJs(`(()=>{document.querySelectorAll('*').forEach(e=>e.setAttribute('data-pre','1'));return true})()`);
    const clicked = await evalJs(`(()=>{
      const all=[...document.querySelectorAll('button,[role="button"],a,[id^="btn"],[data-act],span')];
      const el=all.find(e=>{const t=(e.innerText||e.getAttribute('title')||'').trim();const r=e.getBoundingClientRect();return t===${JSON.stringify(word)}&&r.width>0&&r.height>0;});
      if(!el) return '没找到';
      el.click();
      return '点了';
    })()`);
    await new Promise(r => setTimeout(r, 700));
    const added = await evalJs(`(()=>{
      const fresh=[...document.querySelectorAll('*')].filter(e=>!e.hasAttribute('data-pre'));
      const visible=fresh.filter(e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden';});
      return { count: fresh.length, visible: visible.length, sample: visible.slice(0,6).map(e=>(e.tagName+':'+(e.innerText||'').replace(/\\s+/g,' ').slice(0,26))) };
    })()`);
    out.push({ word, clicked, added });
    console.log(word + ' → ' + clicked + '，新增元素 ' + (added ? added.count : '?') + ' 个，可见 ' + (added ? added.visible : '?') + (added && added.sample && added.sample.length ? '，例如：' + added.sample.join(' | ') : ''));
    await evalJs(`(()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',keyCode:27,bubbles:true}));document.querySelectorAll('*').forEach(e=>e.removeAttribute('data-pre'));return true})()`);
    await new Promise(r => setTimeout(r, 400));
  }
  fs.writeFileSync('D:/codeagent/smoke/ui-nine.json', JSON.stringify(out, null, 2), 'utf8');
  ws.close(); process.exit(0);
})().catch(e => { console.log('出错：' + String(e && e.message || e)); process.exit(1); });
