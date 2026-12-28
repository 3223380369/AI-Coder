'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const diffusion = require('../core/diffusion');
const tool = require('../tools/video_generate');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-local-'));
const oldStatus = diffusion.videoStatus;
const oldGen = diffusion.generateVideo;

(async () => {
  let called = null;
  diffusion.videoStatus = () => ({ available: true, family: 'wan', model: 'wan.gguf' });
  diffusion.generateVideo = async (settings, args) => {
    called = args;
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    fs.writeFileSync(args.out, Buffer.alloc(4096, 7));
    return { ok: true, output: '真实视频扩散（测试桩）', meta: { family: 'wan' } };
  };

  const ws = path.join(dir, 'ws');
  fs.mkdirSync(ws, { recursive: true });
  const r = await tool.run({
    prompt: '海边日落，镜头缓慢推进',
    out: 'out/wan.mp4',
    engine: 'local',
    duration: 1,
    fps: 8,
    width: 256,
    height: 256,
  }, { workspace: ws, settings: { videoEngine: 'local', videoLocalFrames: 9, videoLocalFps: 8 } });

  assert.strictEqual(r.ok, true, '本地视频扩散成功时应返回 ok');
  assert(called, '应调用本地视频扩散');
  assert.strictEqual(called.prompt, '海边日落，镜头缓慢推进');
  assert.strictEqual(called.frames, 9, '1 秒 × 8fps + 1 = 9 帧');
  assert.strictEqual(called.width, 256);
  assert.strictEqual(called.height, 256);
  const out = path.join(ws, 'out', 'wan.mp4');
  assert(fs.existsSync(out), '应产出 mp4 文件');
  assert(fs.statSync(out).size > 1024, '产出文件不能是空壳');
  assert(r.output.includes('真实视频扩散'), '输出应说明走的是视频扩散');

  // local 模式失败必须显式失败，不能悄悄回退分镜。
  diffusion.generateVideo = async () => ({ ok: false, output: '模型加载失败' });
  const bad = await tool.run({ prompt: '失败测试', out: 'out/fail.mp4', engine: 'local' }, {
    workspace: ws, settings: { videoEngine: 'local' },
  });
  assert.strictEqual(bad.ok, false, 'local 模式失败时不能假装成功');
  assert.match(bad.output, /模型加载失败/);

  console.log('video-local.test OK');
})().catch(err => {
  console.error(err && err.stack || err);
  process.exitCode = 1;
}).finally(() => {
  diffusion.videoStatus = oldStatus;
  diffusion.generateVideo = oldGen;
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
});
