const fs = require('fs');
const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
console.log('数据目录: ' + JSON.stringify(store.dirs()));
const s = store.getSettings();
console.log('沙盒执行开关: ' + s.allowCodeExec);
console.log('外部工具配置: ' + JSON.stringify(s.mcpServers || '（空）'));

const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'verify6-' + Date.now() };
function cap(x, n) { x = String(x == null ? '' : x); return x.length > n ? x.slice(0, n) + '…' : x; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 150000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 400) };
}
(async () => {
  const out = [];
  out.push(await call('技能列表', { tool: 'skill_list' }));
  out.push(await call('读技能说明', { tool: 'skill_read', skill: '核验技能包' }));
  out.push(await call('跑命令', { tool: 'run_command', command: 'node -v && echo 核验通过' }));
  out.push(await call('跑代码', { tool: 'run_code', lang: 'node', code: 'console.log("代码执行正常", 6*7)' }));
  out.push(await call('跑项目', { tool: 'run_project', cwd: '.', command: 'node -e "console.log(1+1)"' }));
  out.push(await call('跑测试', { tool: 'run_tests', cwd: '.', command: 'node -e "console.log(2+2)"' }));
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch6.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 260));
})();
