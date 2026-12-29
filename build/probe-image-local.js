// 本地图片引擎：把扩散模块换成“只记录参数不真跑”，看工具到底把哪些设置传下去了
const path = require('path');
const fs = require('fs');
const MOD = path.resolve('D:/codeagent/pc/core/diffusion.js');
const WS = 'D:/codeagent/build/imgtest2';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

let got = null;
require.cache[MOD] = {
  id: MOD, filename: MOD, loaded: true,
  exports: {
    status: () => ({ available: true, family: 'z-image', reason: '' }),
    generate: async (settings, opts) => {
      got = { settings, opts };
      const out = path.resolve(WS, opts.out || 'out/x.png');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, 'png');
      return { ok: true, files: [out], output: '已生成' };
    },
  },
};

const tool = require('D:/codeagent/pc/tools/image_generate.js');

(async () => {
  const settings = {
    imageEngine: 'local', imageLocalModel: 'D:/fake.safetensors', imageLocalBackend: 'cpu',
    imageLocalWidth: 640, imageLocalHeight: 384, imageLocalSteps: 12, imageLocalCfg: 4.5,
    imageLocalNegative: '低清晰度', imageLocalThreads: 6, imageLocalClipOnCpu: true,
    imageLocalVaeTiling: true, imageLocalFlashAttention: true, imageLocalTimeoutSec: 900,
    imageMaxSteps: 150, imageMaxSide: 2048, imageMaxCount: 4, imageAspect: '固定比例',
    imageLocalAutoSize: false, imageLocalCfgScale: 7,
  };
  const r = await tool.run({ prompt: '雪山日出' }, { settings, workspace: WS });
  const o = got && got.opts;
  console.log('结果：' + String(r.output || r.error).slice(0, 40));
  console.log('传下去的：尺寸=' + o.width + '×' + o.height + '，步数=' + o.steps + '，负向=' + o.negative + '，张数=' + o.count + '，种子=' + (o.seed === undefined ? '未传' : o.seed));
  console.log('引擎自己读的：线程=' + settings.imageLocalThreads + '，CFG=' + settings.imageLocalCfg + '，超时=' + settings.imageLocalTimeoutSec);
})();
