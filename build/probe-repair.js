const fs = require('fs');
const ws = 'D:/codeagent/build/repair-ws';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
fs.writeFileSync(ws + '/main.js', 'function add(a,b){ return a - b }\nmodule.exports = add;\n');

const tool = require('D:/codeagent/pc/tools/code_task.js');

let repairCalls = 0;
const complete = async (base, msgs) => {
  const sys = String((msgs[0] && msgs[0].content) || '');
  if (/代码修复子智能体/.test(sys)) {
    repairCalls++;
    return JSON.stringify({ summary: '改回来', files: [{ path: 'main.js', content: 'function add(a,b){ return a + b }\nmodule.exports = add;\n' }], notes: '' });
  }
  if (/计划|拆解|规划/.test(sys)) return JSON.stringify({ steps: ['写实现'], files: ['main.js'] });
  return JSON.stringify({ summary: '写实现', files: [{ path: 'main.js', content: 'function add(a,b){ return a - b }\nmodule.exports = add;\n' }], notes: '' });
};

(async () => {
  for (const limit of [1, 3]) {
    repairCalls = 0;
    const settings = {
      allowCodeExec: true, codeTaskRepairAttempts: limit, testTimeoutSec: 30,
      sandboxBlockNetwork: false, chatModel: '', maxTokens: 512,
    };
    let r;
    try {
      r = await tool.run({ task: '写一个加法函数并自测', files: ['main.js'], apply: true, verify: true, verify_command: 'node -e "process.exit(1)"' },
        { workspace: ws, settings, base: 'http://127.0.0.1:1/v1', complete });
    } catch (e) { r = { ok: false, output: '抛错：' + e.message }; }
    const trace = (r && (r.trace || r.output)) || '';
    console.log('返工上限设 ' + limit + ' → 实际返工 ' + repairCalls + ' 次');
  }
})();
