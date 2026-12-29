const fs = require('fs');
const runCode = require('D:/codeagent/pc/tools/run_code.js');
const WS = 'D:/codeagent/build/sandboxtest3';
fs.rmSync(WS, { recursive: true, force: true }); fs.mkdirSync(WS, { recursive: true });
const base = { allowCodeExec: true, sandboxTrackChanges: true, sandboxMaxCodeKb: 1024, sandboxMaxArgs: 50, codeTimeoutSec: 60 };
(async () => {
  for (const lim of [1, 20000]) {
    const ws = WS + '/' + lim;
    fs.mkdirSync(ws, { recursive: true });
    const r = await runCode.run({ lang: 'node', code: '["a","b","c"].forEach(n=>require("fs").writeFileSync(n+".txt","1"))' },
      { settings: Object.assign({}, base, { sandboxTrackLimit: lim }), workspace: ws });
    console.log('登记上限=' + lim + ' → 记到 ' + (r.changed || []).length + ' 个：' + (r.changed || []).map(x => x.path).join('、'));
  }
})();
