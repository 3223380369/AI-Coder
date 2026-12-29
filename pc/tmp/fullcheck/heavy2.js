const fs = require('fs');
const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'heavy2-' + Date.now() };
function cap(x, n) { x = String(x == null ? '' : x); return x.length > n ? x.slice(0, n) + '…' : x; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 180000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 600) };
}
(async () => {
  const out = [];
  out.push(await call('外部工具发现', { tool: 'mcp_list' }, 60000));
  out.push(await call('容器自检', { tool: 'sandbox_repair' }, 200000));
  out.push(await call('视频分镜合成', { tool: 'video_generate', prompt: '车间里的机械臂缓缓抬起', images: ['样图.png'], engine: 'storyboard', duration: 2, width: 640, height: 360, narration: false, out: 'out/合成片核验.mp4' }, 200000));
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-heavy2.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 500));
})();
