const fs = require('fs');
const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent.js');
const WS = 'D:/codeagent/pc/tmp/fullcheck/ws';
const ctx = { workspace: WS, runId: 'gen-' + Date.now() };
function cap(x, n) { x = String(x == null ? '' : x); return x.length > n ? x.slice(0, n) + '…' : x; }
async function call(label, tool, ms) {
  const t0 = Date.now(); let r;
  try { r = await Promise.race([agent.execTool(tool, ctx), new Promise((_, j) => setTimeout(() => j(new Error('超时')), ms || 180000))]); }
  catch (e) { r = { ok: false, output: '异常：' + e.message }; }
  return { 项: label, 成功: !!(r && r.ok), 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: cap(r && r.output, 400) };
}
(async () => {
  const out = [];
  out.push(await call('语音合成', { tool: 'tts_file', text: '这是一次真实核验，用来确认语音合成能否落地音频文件。', path: '合成语音.wav' }, 150000));
  out.push(await call('语音转写', { tool: 'audio_transcribe', path: '合成语音.wav' }, 200000));
  out.push(await call('图片生成', { tool: 'image_generate', prompt: '一只坐在窗台上的橘猫，写实风格', out: '生成图.png' }, 240000));
  out.push(await call('音乐生成', { tool: 'music_generate', prompt: '轻快的钢琴小品，十秒', path: '生成音乐.wav' }, 240000));
  out.push(await call('音乐理解', { tool: 'music_analyze', path: '样音.wav' }, 200000));
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-gen1.json', JSON.stringify(out, null, 1));
  for (const r of out) console.log((r.成功 ? '通' : '不通') + ' | ' + r.项 + ' | ' + r.秒 + '秒 | ' + r.输出.replace(/\s+/g, ' ').slice(0, 300));
})();
