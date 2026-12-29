// 图片本地引擎的三个开关：文本编码器放处理器、画面切片、闪存加速；另外看超时设置
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
let captured = [];
cp.spawn = (exe, argv) => {
  captured.push(argv.join(' '));
  const { EventEmitter } = require('events');
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => {};
  setTimeout(() => {
    child.emit('close', 1); // 假装失败，只为拿参数，不真跑
  }, 50);
  return child;
};

const d = require('D:/codeagent/pc/core/diffusion.js');
const out = 'D:/codeagent/build/imgflag/out.png';
fs.rmSync('D:/codeagent/build/imgflag', { recursive: true, force: true });
fs.mkdirSync('D:/codeagent/build/imgflag', { recursive: true });

const settings = {
  imageLocalModel: 'D:/codeagent/dl/z-image/z_image_turbo-Q4_K.gguf',
  imageLocalLlm: 'D:/codeagent/dl/translate/Qwen3.5-4B.Q8_0.gguf',
  imageLocalVae: 'D:/codeagent/dl/z-image/z_image_turbo-Q4_K.gguf',
  imageLocalRuntime: 'D:/codeagent/pc/runtime/sd',
  imageLocalBackend: 'cpu',
  imageLocalClipOnCpu: false,
  imageLocalVaeTiling: false,
  imageLocalFlashAttention: false,
  imageLocalWidth: 512,
  imageLocalHeight: 512,
  imageLocalSteps: 6,
  imageTimeoutSec: 55,
  imageLocalTimeoutSec: 55,
};

(async () => {
  const st = d.status(settings);
  console.log('引擎状态：' + (st.available ? '就绪' : '不可用：' + st.reason));
  if (!st.available) return;
  const r = await d.generate(settings, { prompt: '一只猫', out, steps: 6 }, {});
  console.log('生成返回：' + String(r.output || r.error || '').slice(0, 60));
  console.log('引擎参数：' + (captured[0] || '没抓到'));
})();



