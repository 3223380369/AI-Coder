// 图片生成：用假 WebUI 服务接住请求，核对尺寸/步数/采样器/数量/负向词/口令这些设置是否真的进了请求
const http = require('http');
const fs = require('fs');
const path = require('path');
const tool = require('D:/codeagent/pc/tools/image_generate.js');

const WS = 'D:/codeagent/build/imgtest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

// 1×1 透明 PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let last = null;

const srv = http.createServer((req, res) => {
  let b = '';
  req.on('data', (d) => (b += d));
  req.on('end', () => {
    last = { url: req.url, auth: req.headers.authorization || '', body: b ? JSON.parse(b) : null };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ images: [PNG] }));
  });
});

srv.listen(18992, '127.0.0.1', async () => {
  const base = { imageEngine: 'sdwebui', imageApiUrl: 'http://127.0.0.1:18992', imageLocalModel: '', imageFallback: false, imageMaxSteps: 150 };
  const run = async (args, extra) => tool.run(args, { settings: { ...base, ...extra }, workspace: WS });

  const r1 = await run({ prompt: '一只猫', width: 512, height: 768 }, { imageLocalSteps: 9, imageSampler: 'DPM++ 2M', imageLocalNegative: '模糊, 多手', imageApiKey: 'my-key-1' });
  console.log('① 出图结果：' + String(r1.output || r1.error).slice(0, 60));
  console.log('   请求体关键项：尺寸=' + (last.body.width + '×' + last.body.height) + '，步数=' + last.body.steps + '，采样器=' + last.body.sampler_name + '，负向=' + last.body.negative_prompt + '，张数=' + last.body.batch_size);
  console.log('   口令头=' + last.auth);

  const r2 = await run({ prompt: '两只猫', width: 1024, height: 1024, count: 3 }, { imageLocalSteps: 40, imageMaxSteps: 5, imageMaxSide: 640, imageMaxCount: 2 });
  console.log('② 上限压制：请求尺寸=' + (last.body.width + '×' + last.body.height) + '，步数=' + last.body.steps + '，张数=' + last.body.batch_size + '（设了最大边 640、最大步 5、最多 2 张）');
  srv.close();
});

