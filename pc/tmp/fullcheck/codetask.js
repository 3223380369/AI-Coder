const fs = require('fs');
const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent.js');
const settings = store.getSettings();
const BASE = 'http://127.0.0.1:18080';
const complete = async (b, messages, overrides, sig) => {
  const rr = await agent.streamChat({
    base: b || BASE,
    messages,
    settings: Object.assign({}, settings, overrides || {}),
    signal: sig,
    tools: null,
  });
  return (rr && rr.text) || '';
};
(async () => {
  const t0 = Date.now();
  const ctx = {
    workspace: 'D:/codeagent/pc/tmp/fullcheck/ws',
    base: BASE,
    settings,
    complete,
    signal: new AbortController().signal,
    runId: 'codetask-' + Date.now(),
  };
  let r;
  try {
    r = await agent.execTool({ tool: 'code_task', task: '写一个统计文本文件行数的脚本，文件名用 count_lines.js，只依赖内置模块，运行后打印行数。只给文件内容，不要改动其他文件。', apply: false, review: false }, ctx);
  } catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  const rec = { 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: String((r && r.output) || '').slice(0, 2500) };
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-codetask.json', JSON.stringify(rec, null, 1));
  console.log((rec.成功 ? '通' : '不通') + ' | ' + rec.秒 + '秒');
  console.log(rec.输出.replace(/\s+/g, ' ').slice(0, 1200));
})();
