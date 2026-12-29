process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const https = require('https');
const fs = require('fs');
const path = require('path');

const cert = fs.readFileSync('D:/codeagent/build/pack-cert.pem');
const key = fs.readFileSync('D:/codeagent/build/pack-key.pem');

// 四个假工具文件，大小可控；再给一个超大文件用来试大小上限
const files = { 'a\.js': 1000, 'b\.js': 1000, 'c\.js': 1000, 'd\.js': 1000, 'big\.js': 3 * 1024 * 1024 };
let manifestDelay = 0;

const server = https.createServer({ cert, key }, (req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/manifest.json') {
    const body = JSON.stringify({
      tools: Object.keys(files).map(n => ({ file: n, url: 'https://localhost:18443/' + n }))
    });
    const send = () => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(body); };
    if (manifestDelay) setTimeout(send, manifestDelay); else send();
    return;
  }
  const name = url.replace('/', '');
  if (files[name]) {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('x'.repeat(files[name]));
    return;
  }
  res.writeHead(404); res.end('no');
});

server.listen(18443, '127.0.0.1', async () => {
  const toolbox = require('D:/codeagent/pc/core/toolbox.js');
  const base = 'https://localhost:18443/manifest.json';
  const dir = toolbox.userDir();

  const run = async (tag, settings) => {
    fs.readdirSync(dir).filter(f => f.startsWith('.pack-')).forEach(f => { try { fs.unlinkSync(path.join(dir, f)); } catch (_) {} });
    ['a\.js', 'b\.js', 'c\.js', 'd\.js', 'big\.js'].forEach(f => { try { fs.unlinkSync(path.join(dir, f)); } catch (_) {} });
    const t0 = Date.now();
    const r = await toolbox.ensureOptional(Object.assign({ toolPackUrl: base }, settings), true);
    const got = fs.readdirSync(dir).filter(f => files[f]);
    console.log(tag + '：' + JSON.stringify(r) + '，落地文件 ' + got.length + ' 个[' + got.join(',') + ']，用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
  };

  await run('默认（文件上限30、大小上限2M）', {});
  await run('文件数上限设 2', { toolPackMaxFiles: 2 });
  await run('大小上限设 1M（混进一个3M文件）', { toolPackMaxMb: 1 });
  manifestDelay = 3000;
  await run('超时设 1 秒（清单故意慢 3 秒）', { toolPackTimeoutSec: 1 });
  manifestDelay = 0;
  await run('超时设 10 秒（清单慢 3 秒）', { toolPackTimeoutSec: 10, toolPackTimeoutSec2: 0 });

  // 清理
  fs.readdirSync(dir).filter(f => f.startsWith('.pack-') || files[f]).forEach(f => { try { fs.unlinkSync(path.join(dir, f)); } catch (_) {} });
  server.close();
});

