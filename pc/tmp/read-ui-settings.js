'use strict';
// 通过界面层的调试口，读界面真实拿到的设置值，证明重启后前端已经用上新配置。
const http = require('http');

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let b = '';
      res.setEncoding('utf8');
      res.on('data', c => { b += c; });
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

(async () => {
  const list = await getJson('http://127.0.0.1:9222/json/list');
  const page = (list || []).find(t => t.type === 'page');
  if (!page) {
    console.log(JSON.stringify({ error: '没有找到页面', types: (list || []).map(t => t.type) }));
    return;
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const send = (method, params) => new Promise(r => {
    const id = ++seq;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const expr = "(async()=>{const s=await window.api.invoke('settings:get');"
    + "return {coderModel:s.coderModel,embeddingModel:s.embeddingModel,translateModel:s.translateModel,"
    + "coderEngine:s.coderEngine,coderPort:s.coderPort,title:document.title};})()";
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify({ page: page.url, result: (r.result && r.result.result && r.result.result.value) || r.result }, null, 2));
  ws.close();
  process.exit(0);
})().catch(e => { console.log(JSON.stringify({ fatal: String((e && e.message) || e) })); process.exit(1); });
