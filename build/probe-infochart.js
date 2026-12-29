// 中文信息图本地排版开关：开时本地直接排版出图，关掉就不走本地排版
const fs = require('fs');
const ig = require('D:/codeagent/pc/tools/image_generate.js');
const ws = 'D:/codeagent/build/infocard';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
(async () => {
  const on = await ig.run({ prompt: '做一张深圳城市介绍的信息图', out: 'on.png', width: 720, height: 1000 },
    { workspace: ws, settings: { imageInfoChartLocal: true, imageFallback: false, imageLocalModel: 'D:/codeagent/dl/z-image/z_image_turbo-Q4_K.gguf', imageLocalLlm: 'D:/codeagent/dl/translate/Qwen3.5-4B.Q8_0.gguf', imageLocalVae: 'D:/codeagent/dl/z-image/z_image_turbo-Q4_K.gguf', imageLocalRuntime: 'D:/codeagent/pc/runtime/sd', imageLocalBackend: 'cpu' } });
  console.log('开关打开：' + (on.ok ? '出图了，' + (on.local ? '本地排版' : '走在线') + '，文件 ' + (on.files || []).join('、') : '失败 ' + String(on.output).slice(0, 60)));
  const off = await ig.run({ prompt: '做一张深圳城市介绍的信息图', out: 'off.png', width: 720, height: 1000 },
    { workspace: ws, settings: { imageInfoChartLocal: false, imageFallback: false, imageLocalModel: 'D:/codeagent/dl/z-image/z_image_turbo-Q4_K.gguf', imageLocalLlm: 'D:/codeagent/dl/translate/Qwen3.5-4B.Q8_0.gguf', imageLocalVae: 'D:/codeagent/dl/z-image/z_image_turbo-Q4_K.gguf', imageLocalRuntime: 'D:/codeagent/pc/runtime/sd', imageLocalBackend: 'cpu', imageLocalSteps: 1 } });
  console.log('开关关掉：' + (off.ok ? '仍然出图（走别的通道）' : '不出图：' + String(off.output).slice(0, 80)));
})();

