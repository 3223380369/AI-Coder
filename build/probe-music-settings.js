// 音乐生成（HTTP 服务方式）：核对地址、模型名、格式、口令、超时是否真进请求
const http = require('http');
const fs = require('fs');
const path = require('path');
const tool = require('D:/codeagent/pc/tools/music_generate.js');
const WS = 'D:/codeagent/build/musictest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

let got = null;
const srv = http.createServer((req, res) => {
  let b = '';
  req.on('data', (d) => (b += d));
  req.on('end', () => {
    got = { url: req.url, auth: req.headers.authorization || '', body: b ? JSON.parse(b) : null };
    res.writeHead(200, { 'content-type': 'audio/wav' });
    res.end(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(1024)]));
  });
});

srv.listen(18993, '127.0.0.1', async () => {
  const settings = { musicGenEngine: 'http', musicGenUrl: 'http://127.0.0.1:18993', musicGenModel: 'musicgen-medium', musicGenFormat: 'wav', musicGenTimeoutSec: 33, musicGenKey: 'k-123' };
  const r = await tool.run({ prompt: '轻快的钢琴', duration: 12, out: 'a.wav' }, { settings, workspace: WS });
  console.log('结果：' + String(r.output || r.error).slice(0, 50));
  console.log('请求：' + JSON.stringify(got).slice(0, 220));
  srv.close();
});
