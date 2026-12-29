const fs = require('fs');

// 用法：
//   node cdp2.js <表达式文件> [截图输出路径]
//   node cdp2.js --shot <截图输出路径>        只截图
async function main() {
  const args = process.argv.slice(2);
  const isShotOnly = args[0] === '--shot';
  const exprFile = isShotOnly ? null : args[0];
  const shotFile = isShotOnly ? args[1] : args[1];

  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = list.find(x => x.type === 'page' && /index\.html/.test(x.url)) || list.find(x => x.type === 'page');
  if (!page) throw new Error('调试端口里没有页面');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0;
  const pending = new Map();
  ws.addEventListener('message', ev => {
    const d = JSON.parse(ev.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  });
  const send = (method, params) => new Promise(res => {
    const myId = ++seq;
    pending.set(myId, res);
    ws.send(JSON.stringify({ id: myId, method, params: params || {} }));
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', () => rej(new Error('WebSocket 连接失败')));
  });

  const out = {};
  if (exprFile) {
    const expr = fs.readFileSync(exprFile, 'utf8');
    const r = await send('Runtime.evaluate', {
      expression: expr, awaitPromise: true, returnByValue: true,
      allowUnsafeEvalBlockedByCSP: true,
    });
    if (r.result && r.result.exceptionDetails) out.异常 = String(r.result.exceptionDetails.text || JSON.stringify(r.result.exceptionDetails));
    else out.结果 = r.result && r.result.result ? r.result.result.value : r;
  }

  if (shotFile) {
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    if (shot.result && shot.result.data) {
      fs.writeFileSync(shotFile, Buffer.from(shot.result.data, 'base64'));
      out.截图 = shotFile;
      out.截图字节 = fs.statSync(shotFile).size;
    } else out.截图失败 = JSON.stringify(shot).slice(0, 200);
  }

  console.log(JSON.stringify(out, null, 2));
  ws.close();
}

main().catch(e => { console.error('ERR ' + e.message); process.exit(1); });
