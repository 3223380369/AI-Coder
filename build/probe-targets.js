// 用浏览器级调试接口把所有页面目标列出来，看主窗口在不在（Node 自带 WebSocket）
const http = require('http');

function get(url) {
  return new Promise((res, rej) => {
    http.get(url, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res(b)); }).on('error', rej);
  });
}

(async () => {
  const v = JSON.parse(await get('http://127.0.0.1:9222/json/version'));
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  const done = new Promise(resolve => {
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Target.getTargets' }));
    ws.onmessage = ev => {
      const j = JSON.parse(ev.data);
      if (j.id !== 1) return;
      const list = (j.result && j.result.targetInfos) || [];
      console.log(list.length ? list.map(t => t.type + ' | ' + (t.title || '') + ' | ' + String(t.url || '').slice(0, 80)).join('\n') : '（浏览器级别也没有任何页面目标）');
      resolve();
    };
    ws.onerror = () => { console.log('WebSocket 出错'); resolve(); };
  });
  await Promise.race([done, new Promise(r => setTimeout(r, 8000))]);
  try { ws.close(); } catch (_) {}
  process.exit(0);
})();
