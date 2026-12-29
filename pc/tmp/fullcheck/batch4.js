const fs = require('fs');
const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'verify4-' + Date.now() };
function cap(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) + '…' : s; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 150000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 320) };
}
(async () => {
  const out = [];
  out.push(await call('图片缩放转格式', { tool: 'image_edit', path: '样图.png', out: '缩图.jpg', mode: 'resize', width: 320, height: 180, quality: 80 }));
  out.push(await call('图片裁剪', { tool: 'image_edit', path: '样图.png', out: '裁剪图.png', mode: 'crop', width: 200, height: 120, x: 10, y: 10 }));
  out.push(await call('音频裁剪', { tool: 'audio_edit', path: '样音.wav', mode: 'trim', out: '剪音.wav', start: 1, end: 2 }));
  out.push(await call('音频转格式', { tool: 'audio_edit', path: '样音.wav', mode: 'convert', out: '转音.mp3' }));
  out.push(await call('视频裁剪', { tool: 'video_edit', path: '样片.mp4', mode: 'trim', out: '剪片.mp4', start: 0.2, end: 1.2 }));
  out.push(await call('视频抽帧', { tool: 'video_edit', path: '样片.mp4', mode: 'frame', out: '抽帧.png', time: 1 }));
  out.push(await call('视频分离音频', { tool: 'video_edit', path: '样片.mp4', mode: 'audio', out: '分离音.wav' }));
  out.push(await call('多图合成视频', { tool: 'video_compose', images: ['样图.png', '裁剪图.png'], out: '合成片.mp4', duration: 1, width: 320, height: 180, fps: 15 }));
  out.push(await call('知识库入库', { tool: 'kb_add', path: '说明.txt', title: '核验样本' }));
  out.push(await call('知识库列表', { tool: 'kb_list' }));
  out.push(await call('知识库检索', { tool: 'kb_search', query: 'needle' }));
  out.push(await call('知识库删除', { tool: 'kb_remove', title: '核验样本' }));
  out.push(await call('记忆写入', { tool: 'memory_note', text: '核验用的项目约定：所有结论必须来自真实执行', kind: 'convention' }));
  out.push(await call('记忆读取', { tool: 'memory_list' }));
  out.push(await call('技能列表', { tool: 'skill_list' }));
  out.push(await call('外部工具列表', { tool: 'mcp_list' }));
  out.push(await call('外部工具调用', { tool: 'mcp_call', server: 'none', tool: 'none' }));
  out.push(await call('台账建账', { tool: 'task_ledger', action: 'start', title: '核验台账', goal: '验证台账四条动作', acceptance: ['能记录检查点', '能跑真实验收命令'] }));
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-batch4.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 250));
})();
