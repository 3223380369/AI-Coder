'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const diffusion = require('../core/diffusion');

const temp = path.join(os.tmpdir(), 'aider-diffusion-' + Date.now() + '-' + Math.random().toString(16).slice(2));
fs.mkdirSync(temp, { recursive: true });
try {
  const st0 = diffusion.status({ imageLocalRuntime: temp, imageLocalModel: '' });
  assert.strictEqual(st0.available, false, '空目录不应就绪');
  assert(st0.reason.includes('sd.exe') || st0.reason.includes('模型'), '缺失原因应说清');

  fs.mkdirSync(path.join(temp, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(temp, 'sd.exe'), 'fake');
  const model = path.join(temp, 'sd-test.gguf');
  const fd = fs.openSync(model, 'w');
  fs.ftruncateSync(fd, 60 * 1024 * 1024);
  fs.closeSync(fd);

  const st = diffusion.status({ imageLocalRuntime: temp, imageLocalModel: model });
  assert.strictEqual(st.available, true, '有运行时和模型应就绪');
  assert.strictEqual(path.resolve(st.exe), path.resolve(path.join(temp, 'sd.exe')));

  const models = diffusion.listModels([temp]);
  assert(models.some(m => path.resolve(m.path) === path.resolve(model)), '模型扫描应找到扩散权重');
  assert(!models.some(m => /mmproj/i.test(m.name)), '不应把 mmproj 当扩散主模型');

  const bad = diffusion.status({ imageLocalRuntime: temp, imageLocalModel: path.join(temp, 'missing.gguf') });
  assert.strictEqual(bad.available, false, '模型不存在时不能标就绪');

  const vm = path.join(temp, 'wan2.1_t2v_1.3b-q8_0.gguf');
  const vv = path.join(temp, 'wan_2.1_vae_fp32-f16.gguf');
  const vt = path.join(temp, 'umt5-xxl-encoder-Q4_K_M.gguf');
  fs.writeFileSync(vm, 'wan');
  fs.writeFileSync(vv, 'vae');
  fs.writeFileSync(vt, 't5');
  const v0 = diffusion.videoStatus({ videoLocalRuntime: temp, videoLocalModel: vm, videoLocalVae: vv });
  assert.strictEqual(v0.available, false, '缺文本编码器时视频扩散不能标就绪');
  assert(v0.reason.includes('文本编码器'), '要说明缺文本编码器');

  const vs = diffusion.videoStatus({ videoLocalRuntime: temp, videoLocalModel: vm, videoLocalVae: vv, videoLocalTextEncoder: vt });
  assert.strictEqual(vs.available, true, '模型/VAE/文本编码器齐全应就绪');
  assert.strictEqual(vs.family, 'wan', 'Wan 文件名应自动识别家族');

  const built = diffusion.buildVideoArgs({
    videoLocalRuntime: temp, videoLocalModel: vm, videoLocalVae: vv, videoLocalTextEncoder: vt,
    videoLocalWidth: 832, videoLocalHeight: 480, videoLocalFrames: 33, videoLocalFps: 16,
    videoLocalSteps: 20, videoLocalBackend: 'cpu', videoLocalOffload: true, videoLocalVaeTiling: true,
  }, { prompt: '海边日落', out: path.join(temp, 'out.mp4') }, vs, path.join(temp, 'out.mp4'));
  const joined = built.argv.join(' ');
  assert(joined.includes('-M vid_gen'), '必须走 vid_gen 模式');
  assert(joined.includes('--diffusion-model'), '必须传扩散模型');
  assert(joined.includes('--t5xxl'), '必须传文本编码器');
  assert(joined.includes('--vae-format wan'), 'Wan 必须指定 wan VAE 格式');
  assert(joined.includes('--video-frames 33'), '必须传帧数');
  assert.strictEqual(diffusion.normalizeVideoFrames(30), 29, '30 帧应向下对齐到 4n+1');
  assert.strictEqual(diffusion.normalizeVideoFrames(32), 33, '32 帧应向上对齐到 4n+1');
  const vk = diffusion.buildVideoArgs({
    videoLocalRuntime: temp, videoLocalModel: vm, videoLocalVae: vv, videoLocalTextEncoder: vt,
    videoLocalBackend: 'vulkan', videoLocalOffload: true,
  }, { prompt: '海边日落', out: path.join(temp, 'vk.mp4') }, vs, path.join(temp, 'vk.mp4')).argv.join(' ');
  assert(vk.includes('te=cpu,vae=cpu,diffusion=vulkan0'), '卸载模式必须把文本编码器和 VAE 留在 CPU');

  console.log('diffusion.test OK');
} finally {
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) {}
}
