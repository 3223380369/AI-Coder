// 下载“卡住多久算超时”设置：起一个只吐一点就卡住的假服务器，看它是否按设置断掉
const http = require('http');
const fs = require('fs');
const md = require('D:/codeagent/pc/core/model-download.js');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Length': '1000000' });
  res.write(Buffer.alloc(1024, 1));
  // 之后不再发数据，模拟卡住
});

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const dir = 'D:/codeagent/build/dltest';
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const file = { name: 'fake.bin', url: 'http://127.0.0.1:' + port + '/fake.bin', size: 1000000, sha256: '' };
  const t0 = Date.now();
  const r = await md.downloadFile(file, dir, () => {}, () => false, { modelDownloadIdleSec: 2 });
  const sec = (Date.now() - t0) / 1000;
  console.log('设置卡住 2 秒算超时 → 实际 ' + sec.toFixed(1) + ' 秒收尾');
  console.log('结果：' + String(r && (r.ok ? '居然算成功' : r.reason || r.error || JSON.stringify(r))).slice(0, 80));
  server.close();
  process.exit(0);
});
