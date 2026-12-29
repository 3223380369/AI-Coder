const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const sandbox = require('D:/codeagent/pc/core/sandbox.js');
const orig = sandbox.run;
sandbox.run = async function (cmd, opts) {
  console.log('== 实际送进沙盒的命令 ==');
  console.log(cmd);
  console.log('== 沙盒参数 ==');
  console.log(JSON.stringify({ workspace: opts.workspace, cwd: opts.cwd, tool: opts.tool }, null, 1));
  return orig.apply(this, arguments);
};
const runCode = require('D:/codeagent/pc/tools/run_code.js');
(async () => {
  const r = await runCode.run({ lang: 'node', code: 'console.log(1)' }, { workspace: 'D:/codeagent/pc/tmp/fullcheck/ws', settings: store.getSettings() });
  console.log('结果 ok=' + r.ok);
})();
