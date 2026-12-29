'use strict';
// 验证顶部三个菜单按钮的真实效果：编辑 → 光标进输入框；帮助 → 闪提示；文件 → 切到代码视图。
const http = require('http');
function g(u) { return new Promise((s, j) => { http.get(u, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { s(JSON.parse(b)); } catch (e) { j(e); } }); }).on('error', j); }); }

(async () => {
  const l = await g('http://127.0.0.1:9222/json/list');
  const p = l.find(x => x.url.includes('index.html'));
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  let i = 0; const P = new Map();
  ws.addEventListener('message', m => { const o = JSON.parse(m.data); if (o.id && P.has(o.id)) { P.get(o.id)(o); P.delete(o.id); } });
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  const send = (m, pm) => new Promise(res => { const k = ++i; P.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: pm })); });
  const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : (r.result && r.result.exceptionDetails ? '异常:' + r.result.exceptionDetails.text : null); };

  const out = {};

  // 先回对话视图
  await ev(`document.querySelector('[data-view="chat"]').click()`);
  await new Promise(r => setTimeout(r, 300));

  // 编辑
  await ev(`document.getElementById('menuEdit').click()`);
  await new Promise(r => setTimeout(r, 400));
  out.edit = await ev(`(()=>{const a=document.activeElement;return {id:a?a.id:'',tag:a?a.tagName:'',view:[...document.querySelectorAll('[data-view]')].filter(x=>x.classList.contains('active')).map(x=>x.getAttribute('data-view')).join(',')}})()`);

  // 帮助：点完立刻抓提示
  await ev(`(()=>{window.__toasts=[];const mo=new MutationObserver(ms=>{ms.forEach(m=>{m.addedNodes.forEach(n=>{if(n.innerText)window.__toasts.push(n.innerText.replace(/\\s+/g,' ').slice(0,60))})})});mo.observe(document.body,{childList:true,subtree:true});return true})()`);
  await ev(`document.getElementById('menuHelp').click()`);
  await new Promise(r => setTimeout(r, 500));
  out.help = await ev(`(window.__toasts||[]).join(' / ')`);

  console.log('编辑 → 光标落在：' + JSON.stringify(out.edit));
  console.log('帮助 → 提示内容：' + JSON.stringify(out.help));

  // 文件：会弹系统选目录窗口，先切视图
  await ev(`document.getElementById('menuFile').click()`);
  await new Promise(r => setTimeout(r, 1500));
  out.file = await ev(`[...document.querySelectorAll('[data-view]')].filter(x=>x.classList.contains('active')).map(x=>x.getAttribute('data-view')).join(',')`);
  console.log('文件 → 切到视图：' + JSON.stringify(out.file));
  ws.close(); process.exit(0);
})().catch(e => { console.log('出错：' + String(e && e.message || e)); process.exit(1); });
