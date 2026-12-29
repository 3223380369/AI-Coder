// 测试超时：跑一个 30 秒不退出的命令，设置里写 10 秒，看它是否到点掐断
const rp = require('D:/codeagent/pc/tools/run_project.js');
const fs = require('fs');
const ws = 'D:/codeagent/build/runtest';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
(async () => {
  const t0 = Date.now();
  const r = await rp.run({ task: 'x', command: 'node -e "setTimeout(()=>{},30000)"', timeout_sec: 10 },
    { workspace: ws, settings: { allowCodeExec: true, testTimeoutSec: 10, sandboxBlockNetwork: false } });
  console.log('用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
  console.log('输出：' + String(r.output || '').split('\n').filter(x => /超时|退出码|命令/.test(x)).join(' ｜ '));
})();


