const fs = require('fs');
const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'verify7-' + Date.now() };
function cap(x, n) { x = String(x == null ? '' : x); return x.length > n ? x.slice(0, n) + '…' : x; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 150000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 500) };
}
(async () => {
  const out = [];
  out.push(await call('外部工具列表', { tool: 'mcp_list' }, 120000));

  const st = JSON.parse(fs.readFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch4.json', 'utf8'));
  const taskId = /任务\s+([A-Za-z0-9]+)/.exec(st.find(x => x.项 === '台账建账').输出)[1];
  out.push(await call('台账跑真实验收', { tool: 'task_ledger', action: 'verify', task_id: taskId, task: '打印一个数字', command: 'node -e "console.log(42)"' }, 180000));
  out.push(await call('台账关闭', { tool: 'task_ledger', action: 'close', task_id: taskId }));
  out.push(await call('台账再查状态', { tool: 'task_ledger', action: 'status', task_id: taskId }));
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch7.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 380));
})();
