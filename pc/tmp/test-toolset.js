const cp = require('../core/container-provision');
(async () => {
  const r = await cp.provision({ onProgress: m => console.log('[进度] ' + m) });
  console.log('\n结果=' + JSON.stringify(r, null, 2));
})().catch(e => { console.error('异常：' + e.message); process.exit(1); });
