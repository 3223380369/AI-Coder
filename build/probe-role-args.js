// 逐角色验证：专用模型的“上下文”和“端口”两项设置真的进了 llama 服务
const fs = require('fs');
const P = 'D:/codeagent/pc/core/';
const aux = require(P + 'auxmodel');
const MODEL = 'D:/codeagent/dl/Qwen3-Embedding-0.6B-Q8_0.gguf';

const roles = [
  ['别名 辅助多模态', 'media', 'aux'],
  ['联网搜索辅助', 'search', 'search'],
  ['视觉读取', 'vision', 'vision'],
  ['语音转写', 'asr', 'asr'],
  ['翻译', 'translate', 'translate'],
  ['代码子任务', 'coder', 'coder'],
  ['音乐理解', 'music', 'music'],
];

(async () => {
  if (!fs.existsSync(MODEL)) { console.log('没有测试用模型：' + MODEL); return; }
  let i = 0;
  for (const [name, role, pre] of roles) {
    i++;
    const ctx = 3000 + i * 100;   // 故意给一个特殊值
    const port = 18150 + i;       // 故意换端口
    const settings = {
      gpuLayers: 0, threads: 4, batch: 256, modelStopTimeoutSec: 5,
      [pre + 'Model']: MODEL,
      [pre + 'Mmproj']: '',
      [pre + 'Ctx']: ctx,
      [pre + 'Port']: port,
      [pre + 'LoadTimeoutSec']: 120,
      [pre + 'TimeoutSec']: 60,
    };
    try {
      const svc = await aux.ensure(settings, role);
      const realPort = svc && svc.port;
      let nCtx = '';
      try {
        const r = await fetch('http://127.0.0.1:' + realPort + '/props');
        const j = await r.json();
        nCtx = (j && (j.n_ctx || (j.default_generation_settings && j.default_generation_settings.n_ctx))) || '';
      } catch (e) { nCtx = '取不到'; }
      console.log(name + '：设置上下文 ' + ctx + '、端口 ' + port + ' → 实际端口 ' + realPort + '、服务自报上下文 ' + nCtx);
      await aux.stop(role);
    } catch (e) {
      console.log(name + '：失败 ' + String(e.message || e).slice(0, 120));
    }
  }
})();
