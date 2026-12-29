// 音乐服务：端口和设备设置是否真的用在启动参数里
const cp = require('child_process');
const { EventEmitter } = require('events');
let captured = null;
const realSpawn = cp.spawn;
cp.spawn = (cmd, argv, opts) => {
  captured = { cmd, argv, env: (opts && opts.env) || {} };
  const child = new EventEmitter();
  child.kill = () => {};
  child.stdin = { write() {}, end() {} };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  return child;
};
const ms = require('D:/codeagent/pc/core/music-service.js');
(async () => {
  const st = ms.status({ musicGenModelDir: 'D:/codeagent/dl/music' });
  console.log('音乐服务状态：' + (st.ready ? '就绪' : '不可用：' + st.reason));
  if (!st.ready) { cp.spawn = realSpawn; return; }
  const p = ms.ensureService({ musicGenServicePort: 18199, musicGenModelDir: 'D:/codeagent/dl/music', musicGenDevice: 'cpu', musicGenLoadTimeoutSec: 3 }).catch(e => e);
  await new Promise(r => setTimeout(r, 500));
  if (captured) {
    console.log('启动参数里的端口：' + captured.env.MUSICGEN_PORT + '；设备：' + captured.env.MUSICGEN_DEVICE);
  } else {
    console.log('没有观察到启动动作（可能复用了已在跑的服务）');
  }
  await Promise.race([p, new Promise(r => setTimeout(r, 200))]);
  cp.spawn = realSpawn;
})();

