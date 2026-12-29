const http = require('http');
const fs = require('fs');
const remote = require('D:/codeagent/pc/core/model-catalog-remote.js');
const dir = 'D:/codeagent/build/catalogtest2';
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const payload = JSON.stringify({ packs: [{ id: 'probe-pack', title: '测试包', role: 'main', files: [{ name: 'a.gguf', url: 'http://127.0.0.1:18995/a.gguf', size: 100, sha256: 'a'.repeat(64) }] }] });
const srv = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(payload); });
srv.listen(18995, '127.0.0.1', async () => {
  const r = await remote.load({ cacheDir: dir, fallback: [{ id: '内置包' }], url: 'http://127.0.0.1:18995/cat.json', ttlSec: 3600, timeoutMs: 8000 });
  console.log('错误信息：' + (r.error || '无'));
  console.log('来源：' + r.source + '，包数 ' + r.packs.length);
  srv.close();
});


