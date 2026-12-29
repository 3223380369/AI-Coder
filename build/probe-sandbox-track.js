const fs = require('fs');
const runCode = require('D:/codeagent/pc/tools/run_code.js');
const WS = 'D:/codeagent/build/sandboxtest2';
fs.rmSync(WS, { recursive: true, force: true }); fs.mkdirSync(WS, { recursive: true });
const base = { allowCodeExec: true, sandboxTrackLimit: 20000, sandboxMaxCodeKb: 1024, sandboxMaxArgs: 50, codeTimeoutSec: 120 };
(async () => {
  let r = await runCode.run({ lang: 'node', code: 'require("fs").writeFileSync("甲.txt","1"); require("fs").writeFileSync("乙.txt","2")' },
    { settings: Object.assign({}, base, { sandboxTrackChanges: true }), workspace: WS });
  console.log('登记开 → ' + JSON.stringify(r.changed));
  r = await runCode.run({ lang: 'node', code: 'require("fs").writeFileSync("丙.txt","3")' },
    { settings: Object.assign({}, base, { sandboxTrackChanges: false }), workspace: WS });
  console.log('登记关 → ' + JSON.stringify(r.changed));
})();
