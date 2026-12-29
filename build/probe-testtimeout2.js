const rp = require('D:/codeagent/pc/tools/run_project.js');
const fs = require('fs');
const ws = 'D:/codeagent/build/runtest';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
(async () => {
  const t0 = Date.now();
  const r = await rp.run({ task: 'custom', command: 'node -e "setTimeout(()=>{},30000)"', timeout_sec: 10 },
    { workspace: ws, settings: { allowCodeExec: true, testTimeoutSec: 10, sandboxBlockNetwork: false } });
  console.log('用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
  console.log('原始返回：' + JSON.stringify(r).slice(0, 500));
})();

