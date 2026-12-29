'use strict';
// 代码视图全流程真测：新建文件 → 写内容 → 保存 → 运行 → 清空输出 → 解释/查错/注释 → 刷新树 → 网页预览 → 删除。
const http = require('http');
const fs = require('fs');

function g(u) { return new Promise((s, j) => { http.get(u, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { s(JSON.parse(b)); } catch (e) { j(e); } }); }).on('error', j); }); }

(async () => {
  const l = await g('http://127.0.0.1:9222/json/list');
  const p = l.find(x => x.url.includes('index.html'));
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  let i = 0; const P = new Map();
  ws.addEventListener('message', m => { const o = JSON.parse(m.data); if (o.id && P.has(o.id)) { P.get(o.id)(o); P.delete(o.id); } });
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); });
  const send = (m, pm) => new Promise(res => { const k = ++i; P.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: pm })); });
  const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) return '__ERR__' + (r.result.exceptionDetails.text || ''); return r.result && r.result.result ? r.result.result.value : null; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const log = [];
  const step = (name, detail) => { log.push({ name, detail }); console.log(name + ' → ' + JSON.stringify(detail)); };

  const toastText = () => ev(`document.getElementById('toast').textContent`);
  const activeView = () => ev(`[...document.querySelectorAll('[data-view]')].filter(x=>x.classList.contains('active')).map(x=>x.getAttribute('data-view')).join(',')`);

  // 1. 进代码视图
  await ev(`document.querySelector('[data-view="code"]').click()`);
  await wait(1200);
  step('进入代码视图', await activeView());

  // 2. 新建文件（弹窗填名字）
  const makeFile = async (name, content) => {
    await ev(`document.getElementById('btnNewFile').click()`);
    await wait(500);
    const shown = await ev(`document.getElementById('promptModal') ? !document.getElementById('promptModal').classList.contains('hidden') : false`);
    await ev(`document.getElementById('promptInput').value = ${JSON.stringify(name)}; document.getElementById('promptOk').click()`);
    await wait(1200);
    const opened = await ev(`document.getElementById('editorName').textContent`);
    await ev(`(()=>{const es=window.monaco.editor.getEditors(); if(es&&es[0]) { es[0].setValue(${JSON.stringify(content)}); return true } return false})()`);
    await wait(300);
    return { dialogShown: shown, openedName: opened };
  };

  const f1 = await makeFile('冒烟代码.js', "console.log('界面跑代码成功')\n");
  step('新建代码文件', f1);

  // 3. 保存
  await ev(`document.getElementById('btnSaveFile').click()`);
  await wait(800);
  step('保存', await toastText());

  // 4. 运行当前代码
  await ev(`document.getElementById('btnRunJs').click()`);
  await wait(4000);
  step('运行代码', String(await ev(`document.getElementById('console').textContent`)).slice(0, 200));

  // 5. 清空输出
  await ev(`document.getElementById('btnClearOut').click()`);
  await wait(300);
  step('清空输出', JSON.stringify(await ev(`document.getElementById('console').textContent`)));

  // 6. 解释 / 查错 / 注释（会把提示词送进对话输入框并切视图）
  for (const [btn, label] of [['btnAskExplain', '解释'], ['btnAskFix', '查错'], ['btnAskNote', '注释']]) {
    await ev(`document.querySelector('[data-view="code"]').click()`);
    await wait(600);
    await ev(`document.getElementById('${btn}').click()`);
    await wait(900);
    const view = await activeView();
    const input = await ev(`document.getElementById('input').value.slice(0, 40)`);
    step(label, { view, input });
  }

  // 7. 刷新文件树
  await ev(`document.querySelector('[data-view="code"]').click()`);
  await wait(600);
  const before = await ev(`document.getElementById('fileTree').children.length`);
  await ev(`document.getElementById('btnRefreshTree').click()`);
  await wait(1500);
  const after = await ev(`document.getElementById('fileTree').children.length`);
  step('刷新文件树', { 前: before, 后: after });

  // 8. 网页预览
  const f2 = await makeFile('冒烟网页.html', '<!doctype html><html><body><h1>预览成功</h1></body></html>');
  await ev(`document.getElementById('btnSaveFile').click()`);
  await wait(800);
  await ev(`document.getElementById('btnPreviewHtml').click()`);
  await wait(1500);
  step('网页预览', {
    文件: f2.openedName,
    预览层可见: await ev(`(()=>{const e=document.getElementById('htmlPreview');return e?!e.classList.contains('hidden'):'无预览层'})()`),
    提示: await toastText(),
  });

  fs.writeFileSync('D:/codeagent/smoke/ui-code-report.json', JSON.stringify(log, null, 2), 'utf8');
  ws.close(); process.exit(0);
})().catch(e => { console.log('出错：' + String(e && e.message || e)); process.exit(1); });
