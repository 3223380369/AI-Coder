const fs = require('fs');
const os = require('os');
const path = require('path');
const runCode = require('D:/codeagent/pc/tools/run_code');

const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-'));
fs.writeFileSync(path.join(ws, 'mod.py'), 'VALUE = "ok-标记"\n', 'utf8');
const settings = { allowCodeExec: true, sandboxTrackChanges: false, codeTimeoutSec: 60 };

(async () => {
  let r = await runCode.run({ lang: 'python', code: 'import sys,os\nprint("CWD=",os.getcwd())\nprint("PATH=",sys.path)\nprint("PP=",os.environ.get("PYTHONPATH"))' }, { workspace: ws, settings });
  console.log('--- 探查 ---\n' + r.output);
  r = await runCode.run({ lang: 'python', code: 'import mod\nprint(mod.VALUE)' }, { workspace: ws, settings });
  console.log('--- 导入 ---\n' + r.output);
  console.log('--- 目录 ---');
  console.log(fs.readdirSync(ws).join(' | '));
})();
