const fs = require('fs');
const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'verify8-' + Date.now() };
function cap(x, n) { x = String(x == null ? '' : x); return x.length > n ? x.slice(0, n) + '…' : x; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 180000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 600) };
}
(async () => {
  const out = [];
  out.push(await call('外部工具调用', { tool: 'mcp_call', server: 'mock', tool: 'audit_probe', arguments: { text: '核验链路' } }, 60000));

  const s = await call('台账建账', { tool: 'task_ledger', action: 'start', title: '核验台账二', goal: '走完建账、检查点、逐项验收、关闭', acceptance: ['打印一', '打印二'] });
  out.push(s);
  const m = /任务\s+([A-Za-z0-9]+)/.exec(s.输出);
  const id = m ? m[1] : '';
  out.push(await call('台账记检查点', { tool: 'task_ledger', action: 'checkpoint', task_id: id, plan: '两项验收都要真跑命令', note: '开始验收' }));
  out.push(await call('台账验收第一项', { tool: 'task_ledger', action: 'verify', task_id: id, acceptance_id: 'A1', task: '打印一', command: 'node -e "console.log(1)"' }));
  out.push(await call('台账验收第二项', { tool: 'task_ledger', action: 'verify', task_id: id, acceptance_id: 'A2', task: '打印二', command: 'node -e "console.log(2)"' }));
  out.push(await call('台账关闭', { tool: 'task_ledger', action: 'close', task_id: id }));
  out.push(await call('台账查状态', { tool: 'task_ledger', action: 'status', task_id: id }));
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch8.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 300));
})();
