// 验证下载的三项设置：单文件大小上限、超时时间、磁盘预留
const http = require('http');
const fs = require('fs');
const path = require('path');
const tool = require('D:/codeagent/pc/tools/download_file.js');

const WS = 'D:/codeagent/build/dltest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

const SIZE = 3 * 1024 * 1024; // 3MB
const srv = http.createServer((req, res) => {
  const slow = /slow/.test(req.url);
  res.writeHead(200, { 'Content-Length': String(SIZE) });
  const chunk = Buffer.alloc(64 * 1024, 65);
  let sent = 0;
  const push = () => {
    if (sent >= SIZE) { res.end(); return; }
    res.write(chunk);
    sent += chunk.length;
    setTimeout(push, slow ? 400 : 5);
  };
  push();
});

srv.listen(18991, '127.0.0.1', async () => {
  const base = { chatModel: '', workspace: WS };
  const call = async (args, settings) => {
    const r = await tool.run(args, { settings, workspace: WS });
    return (r && (r.output || r.error) || '').toString().replace(/\s+/g, ' ').slice(0, 120);
  };

  console.log('① 设上限 1MB，下 3MB 文件 → ' + await call({ url: 'http://127.0.0.1:18991/a.bin', path: 'a.bin' }, { ...base, downloadCapMb: 1 }));
  console.log('② 上限 0（不限），同一文件 → ' + await call({ url: 'http://127.0.0.1:18991/a.bin', path: 'a.bin', max_mb: 0 }, { ...base, downloadCapMb: 0 }));
  const st = fs.existsSync(path.join(WS, 'a.bin')) ? fs.statSync(path.join(WS, 'a.bin')).size : 0;
  console.log('   落地文件大小 ' + Math.round(st / 1024) + 'KB');
  console.log('③ 超时设 1 秒，下慢速文件 → ' + await call({ url: 'http://127.0.0.1:18991/slow.bin', path: 'slow.bin' }, { ...base, downloadTimeoutSec: 1 }));
  srv.close();
});

