const fs = require('fs');

async function main() {
  const exprArg = process.argv[2];
  if (!exprArg) throw new Error('缺少表达式文件参数');
  const expr = fs.readFileSync(exprArg, 'utf8');
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = list.find(x => x.type === 'page' && /index\.html/.test(x.url)) || list.find(x => x.type === 'page');
  if (!page) throw new Error('调试端口里没有页面');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', ev => {
    const d = JSON.parse(ev.data);
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d);
      pending.delete(d.id);
    }
  });
  const send = (method, params) => new Promise(res => {
    const myId = ++seq;
    pending.set(myId, res);
    ws.send(JSON.stringify({ id: myId, method, params }));
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', () => rej(new Error('WebSocket 连接失败')));
  });
  const r = await send('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
    allowUnsafeEvalBlockedByCSP: true,
  });
  if (r.result && r.result.exceptionDetails) {
    console.log('异常：' + JSON.stringify(r.result.exceptionDetails.text || r.result.exceptionDetails));
  } else {
    console.log(JSON.stringify(r.result && r.result.result ? r.result.result.value : r, null, 2));
  }
  ws.close();
}

main().catch(e => { console.error('ERR ' + e.message); process.exit(1); });
