const fs = require('fs');
const agent = require('D:/codeagent/pc/core/agent.js');
const store = require('D:/codeagent/pc/core/store.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'verify2-' + Date.now() };
console.log('真实设置里的执行开关: ' + JSON.stringify({
  allowExec: store.getSettings().allowExec,
  sandbox: store.getSettings().sandboxEnabled,
  keys: Object.keys(store.getSettings()).filter(k => /exec|sandbox|shell|run/i.test(k))
}));

function cap(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '…' : s; }
async function call(label, tool, ms) {
  const t0 = Date.now();
  let r;
  try {
    r = await Promise.race([
      agent.execTool(tool, ctx),
      new Promise((_, rej) => setTimeout(() => rej(new Error('超时')), ms || 120000)),
    ]);
  } catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 300) };
}

(async () => {
  fs.writeFileSync(WS + '/英文示例.js', [
    'function add(a, b) { return a + b; }',
    'class Calculator { sub(x, y) { return x - y; } }',
    'const total = add(1, 2);',
    'module.exports = { add, Calculator };'
  ].join('\n'), 'utf8');

  const out = [];
  out.push(await call('跑命令', { tool: 'run_command', command: 'node -v && echo 核验通过' }));
  out.push(await call('跑代码', { tool: 'run_code', lang: 'node', code: 'console.log("代码执行正常", 6*7)' }));
  out.push(await call('跑项目', { tool: 'run_project', cwd: '.', command: 'node -e "console.log(1+1)"' }));
  out.push(await call('跑测试', { tool: 'run_tests', cwd: '.', command: 'node -e "console.log(2+2)"' }));
  out.push(await call('依赖审计', { tool: 'dependency_audit', path: '.' }));
  out.push(await call('代码结构英文', { tool: 'code_outline', path: '英文示例.js' }));
  out.push(await call('代码结构中文', { tool: 'code_outline', path: '示例.js' }));

  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch2.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 220));
})();
