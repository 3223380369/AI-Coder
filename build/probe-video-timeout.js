// 视频本地扩散的“超时秒数”设置：用一个永不退出的假引擎，看它是否按设置到点杀掉
const cp = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
let killedAt = 0;
cp.spawn = () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => { killedAt = Date.now(); child.emit('close', null); };
  child.pid = 1234;
  child.stdin = { write() {}, end() {} };
  return child;
};
const d = require('D:/codeagent/pc/core/diffusion.js');
const dir = 'D:/codeagent/dl/wan21-t2v-1.3b';
const files = fs.readdirSync(dir);
const gguf = files.filter(f => /\.gguf$|\.safetensors$/i.test(f));
const settings = {
  videoLocalRuntime: 'D:/codeagent/pc/runtime/sd',
  videoLocalModel: dir + '/' + gguf[0],
  videoLocalVae: dir + '/' + (files.find(f => /vae/i.test(f)) || gguf[0]),
  videoLocalTextEncoder: dir + '/' + (files.find(f => /t5|umt5|encoder/i.test(f)) || gguf[0]),
  videoLocalTimeoutSec: 2,
  videoLocalThreads: 4,
};
(async () => {
  const st = d.videoStatus(settings);
  console.log('视频引擎状态：' + (st.available ? '就绪' : '不可用：' + st.reason));
  if (!st.available) return;
  const t0 = Date.now();
  const r = await d.generateVideo(settings, { prompt: '测试', out: 'D:/codeagent/build/vidtimeout/a.mp4' }, {});
  const sec = (Date.now() - t0) / 1000;
  console.log('结果：' + String(r.output || r.error || '').slice(0, 80));
  console.log('设置 2 秒超时 → 实际 ' + sec.toFixed(1) + ' 秒后收尾；引擎是否被杀：' + (killedAt ? '是' : '否'));
})();
