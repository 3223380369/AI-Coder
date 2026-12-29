const fs = require('fs');
const store = require('D:/codeagent/pc/core/store.js');
store.init({ getPath: () => process.env.APPDATA });
const agent = require('D:/codeagent/pc/core/agent.js');
(async () => {
  const t0 = Date.now();
  const r = await agent.execTool({ tool: 'video_generate', prompt: '一只白猫在窗台上缓慢转头', engine: 'local', duration: 2, out: 'out/本地扩散核验.mp4' },
    { workspace: 'D:/codeagent/pc/tmp/fullcheck/ws', runId: 'vlocal-' + Date.now() });
  const rec = { 成功: !!r.ok, 秒: Math.round((Date.now() - t0) / 100) / 10, 输出: String(r.output || '').slice(0, 1500) };
  fs.writeFileSync('D:/codeagent/pc/tmp/fullcheck/result-video-local.json', JSON.stringify(rec, null, 1));
  console.log((rec.成功 ? '通' : '不通') + ' | ' + rec.秒 + '秒');
  console.log(rec.输出.replace(/\s+/g, ' ').slice(0, 800));
})();
