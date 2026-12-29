const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const runCode = require('D:/codeagent/pc/tools/run_code.js');
(async () => {
  const r = await runCode.run({ lang: 'node', code: 'console.log("最小复现", 1+1)' }, { workspace: 'D:/codeagent/pc/tmp/fullcheck/ws', settings: store.getSettings() });
  console.log('完整返回：');
  console.log(JSON.stringify(r, null, 1).slice(0, 2000));
})();
