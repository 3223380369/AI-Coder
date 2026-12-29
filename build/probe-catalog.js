// 远程模型目录：地址、缓存时效、超时是否真生效
const http = require('http');
const fs = require('fs');
const path = require('path');
const remote = require('D:/codeagent/pc/core/model-catalog-remote.js');

const dir = 'D:/codeagent/build/catalogtest';
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

let hits = 0;
const payload = JSON.stringify({ packs: [{ id: 'probe-pack', title: '测试包', role: 'main', files: [{ name: 'a.gguf', url: 'http://127.0.0.1:18994/a.gguf', size: 100, sha256: 'a'.repeat(64) }] }] });
const srv = http.createServer((req, res) => {
  hits++;
  if (req.url.includes('slow')) {
    setTimeout(() => { res.writeHead(200); res.end(payload); }, 3000);
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(payload);
});

srv.listen(18994, '127.0.0.1', async () => {
  const base = { cacheDir: dir, fallback: [{ id: '内置包' }] };
  let r = await remote.load(Object.assign({}, base, { url: 'http://127.0.0.1:18994/cat.json', ttlSec: 3600, timeoutMs: 8000 }));
  console.log('第一次：拿到 ' + r.packs.length + ' 个包，来源 ' + (r.source || '未知') + '，服务器被访问 ' + hits + ' 次');
  r = await remote.load(Object.assign({}, base, { url: 'http://127.0.0.1:18994/cat.json', ttlSec: 3600, timeoutMs: 8000 }));
  console.log('第二次（缓存时效内）：服务器被访问 ' + hits + ' 次（应还是 1）');
  r = await remote.load(Object.assign({}, base, { url: 'http://127.0.0.1:18994/cat.json', ttlSec: 1, timeoutMs: 8000 }));
  await new Promise(x => setTimeout(x, 1200));
  r = await remote.load(Object.assign({}, base, { url: 'http://127.0.0.1:18994/cat.json', ttlSec: 1, timeoutMs: 8000 }));
  console.log('时效设 1 秒并等过期：服务器被访问 ' + hits + ' 次（应变多）');
  const t0 = Date.now();
  r = await remote.load(Object.assign({}, base, { url: 'http://127.0.0.1:18994/slow.json', ttlSec: 0, timeoutMs: 1000 }));
  console.log('超时设 1 秒对慢接口：' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒返回，包数 ' + r.packs.length + '，来源 ' + (r.source || '未知'));
  srv.close();
});


