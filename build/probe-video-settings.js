// 视频生成：把扩散模块换成记录参数的假实现，核对尺寸/帧数/步数/上限压制是否真按设置走
const path = require('path');
const fs = require('fs');
const MOD = path.resolve('D:/codeagent/pc/core/diffusion.js');
const WS = 'D:/codeagent/build/vidtest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

let got = null;
require.cache[MOD] = {
  id: MOD, filename: MOD, loaded: true,
  exports: {
    status: () => ({ available: false, family: '', reason: '测试里不跑本地图' }),
    videoStatus: () => ({ available: true, family: 'wan', reason: '' }),
    generateVideo: async (settings, opts) => {
      got = opts;
      const out = path.resolve(WS, opts.out || 'out/v.mp4');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, 'mp4');
      return { ok: true, file: out, output: '已生成视频' };
    },
  },
};

const tool = require('D:/codeagent/pc/tools/video_generate.js');

(async () => {
  const settings = {
    videoEngine: 'local', videoLocalModel: 'D:/fake-video.gguf',
    videoLocalWidth: 512, videoLocalHeight: 288, videoLocalFps: 12, videoLocalFrames: 24,
    videoLocalSteps: 10, videoLocalCfg: 3.5, videoLocalNegative: '糊',
    videoLocalThreads: 6, videoLocalOffload: false, videoLocalVaeTiling: true,
    videoLocalTemporalTiling: true, videoLocalTimeoutSec: 1200,
    videoMaxWidth: 640, videoMaxHeight: 360, videoMaxFps: 16, videoMaxDuration: 4, videoMaxScenes: 2,
  };
  const r = await tool.run({ prompt: '海浪拍岸', duration: 20, fps: 60 }, { settings, workspace: WS });
  console.log('结果：' + String(r.output || r.error).slice(0, 40));
  console.log('传下去：' + JSON.stringify(got || {}).slice(0, 260));
})();

