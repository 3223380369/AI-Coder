const fs = require('fs');
const agent = require('D:/codeagent/pc/core/agent.js');
const store = require('D:/codeagent/pc/core/store.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'verify5-' + Date.now() };
function cap(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '…' : s; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 150000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 400) };
}
(async () => {
  const out = [];
  // 技能包
  out.push(await call('技能列表含新包', { tool: 'skill_list' }));
  out.push(await call('读技能说明', { tool: 'skill_read', skill: '核验技能包' }));

  // 台账后续三步
  const st = JSON.parse(fs.readFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch4.json', 'utf8'));
  const t = st.find(x => x.项 === '台账建账');
  const idm = /任务\s+([A-Za-z0-9]+)/.exec(t.输出);
  const taskId = idm ? idm[1] : '';
  console.log('台账编号: ' + taskId);
  out.push(await call('台账记检查点', { tool: 'task_ledger', action: 'checkpoint', task_id: taskId, plan: '第一步已经真实执行完毕', note: '核验写一条检查点' }));
  out.push(await call('台账跑真实验收', { tool: 'task_ledger', action: 'verify', task_id: taskId, task: '打印一个数字', command: 'node -e "console.log(42)"' }, 180000));
  out.push(await call('台账状态', { tool: 'task_ledger', action: 'status', task_id: taskId }));
  out.push(await call('台账关闭', { tool: 'task_ledger', action: 'close', task_id: taskId }));

  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch5.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 300));
})();
