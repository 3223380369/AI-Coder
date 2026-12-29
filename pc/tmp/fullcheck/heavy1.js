const fs = require('fs');
const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'heavy-' + Date.now() };
function cap(x, n) { x = String(x == null ? '' : x); return x.length > n ? x.slice(0, n) + '…' : x; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 180000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 500) };
}
(async () => {
  const out = [];
  out.push(await call('安装核验', { tool: 'apk_verify', apk: 'D:/codeagent/release/AI-Coder-0.3.97.apk', list_files: false }, 200000));
  out.push(await call('运行时检测', { tool: 'runtime_bootstrap', name: 'python' }, 120000));
  out.push(await call('程序验收', { tool: 'app_verify', exe: 'C:/Windows/System32/notepad.exe', wait_ms: 3500, keep: false }, 120000));
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-heavy1.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 400));
})();
