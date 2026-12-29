'use strict';
// 界面逐个点（第二版）：给每个元素打唯一标记再点，判定看节点数、结构长度、面板可见数、视图。
const http = require('http');
const fs = require('fs');

function getJson(url) {
  return new Promise((res, rej) => {
    http.get(url, r => { let s = ''; r.on('data', d => { s += d; }); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { rej(e); } }); }).on('error', rej);
  });
}

(async () => {
  const list = await getJson('http://127.0.0.1:9222/json/list');
  const page = list.find(x => x.url.includes('index.html'));
  if (!page) { console.log('没找到页面'); process.exit(2); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', m => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  });
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  const send = (method, params) => new Promise(res => { const myId = ++id; pending.set(myId, res); ws.send(JSON.stringify({ id: myId, method, params })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) return { __err: String(r.result.exceptionDetails.text || '') };
    return r.result && r.result.result ? r.result.result.value : undefined;
  };

  const NODES = `document.getElementsByTagName('*').length`;
  const HTML = `document.body.innerHTML.length`;
  const VIEW = `[...document.querySelectorAll('[data-view]')].filter(x=>x.classList.contains('active')||x.classList.contains('on')).map(x=>x.getAttribute('data-view')).join(',')`;
  const PANES = `[...document.querySelectorAll('.modal,.panel,.drawer,.sheet,.overlay,.pop')].filter(x=>{const r=x.getBoundingClientRect();const s=getComputedStyle(x);return r.width>50&&r.height>50&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity||1)>0.1;}).length`;

  const snap = async () => evalJs(`(()=>({n:${NODES},h:${HTML},v:${VIEW},p:${PANES}}))()`);

  // 打标记
  const items = await evalJs(`(() => {
    const els = [...document.querySelectorAll('button,[role="button"],a,[data-view],[id^="btn"],[id^="chip"],[data-act]')];
    const out = [];
    els.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      const visible = r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
      if (!visible) return;
      el.setAttribute('data-sw-t', String(i));
      out.push({
        mark: String(i),
        id: el.id || '',
        view: el.getAttribute('data-view') || '',
        text: (el.innerText || el.getAttribute('title') || el.getAttribute('aria-label') || '').replace(/\\s+/g,' ').trim().slice(0,30),
        disabled: !!el.disabled,
      });
    });
    return out;
  })()`);

  if (!Array.isArray(items)) { console.log('取元素失败：' + JSON.stringify(items)); process.exit(3); }
  console.log('可见可点元素 ' + items.length + ' 个');

  const DANGER = /清空|删除|移除|退出|停止|重置|卸载|恢复默认|取消全部|彻底|清除/i;
  const results = [];
  for (const it of items) {
    if (it.disabled) { results.push(Object.assign({}, it, { skipped: '当前不可用' })); continue; }
    if (DANGER.test(it.text)) { results.push(Object.assign({}, it, { skipped: '危险按钮未点' })); continue; }
    const b = await snap();
    await evalJs(`(()=>{const el=document.querySelector('[data-sw-t="${it.mark}"]'); if(el) el.click(); return true;})()`);
    await new Promise(r => setTimeout(r, 500));
    const a = await snap();
    const diff = a && b && !a.__err && !b.__err ? (a.n - b.n) + (a.h - b.h) + (a.p - b.p) : 0;
    const viewChanged = a && b && a.v !== b.v;
    const changed = !!viewChanged || Math.abs(diff) > 3;
    results.push(Object.assign({}, it, { before: b && (b.v + '/p' + b.p + '/n' + b.n), after: a && (a.v + '/p' + a.p + '/n' + a.n), changed }));
    // 收尾：关掉打开的层
    await evalJs(`(()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',keyCode:27,bubbles:true}));document.querySelectorAll('.modal .close,.modal [data-close],.close,.sheet .close').forEach(b=>{try{b.click()}catch(e){}});return true})()`);
    await new Promise(r => setTimeout(r, 300));
  }

  fs.writeFileSync('D:/codeagent/smoke/ui-click-report.json', JSON.stringify(results, null, 2), 'utf8');
  const clicked = results.filter(x => !x.skipped);
  const worked = clicked.filter(x => x.changed);
  console.log('实际点了 ' + clicked.length + '，有反应 ' + worked.length + '，没反应 ' + (clicked.length - worked.length));
  console.log('没反应：' + clicked.filter(x => !x.changed).map(x => (x.text || x.id || x.mark)).join('、'));
  ws.close();
  process.exit(0);
})().catch(e => { console.log('出错：' + String(e && e.message || e)); process.exit(1); });
