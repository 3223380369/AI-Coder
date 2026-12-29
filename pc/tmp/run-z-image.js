'use strict';
const fs = require('fs');
const path = require('path');
const tool = require('D:/codeagent/pc/tools/image_generate.js');
const base = JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Roaming/AICoder/settings.json', 'utf8'));
const settings = Object.assign({}, base, {
  imageEngine: 'local',
  imageLocalFamily: 'z-image',
  imageLocalBackend: 'cpu',
  imageLocalThreads: 8,
  imageLocalSteps: 8,
  imageLocalTimeoutSec: 1500,
  imageLocalWidth: 512,
  imageLocalHeight: 512,
  imageLocalCfg: 1,
  imageLocalVaeTiling: true,
  imageLocalFlashAttention: false,
});
const ws = 'D:/codeagent/tmp/p0-035-clean';
fs.mkdirSync(path.join(ws, 'out'), { recursive: true });
tool.run({
  prompt: '夜晚的深圳湾，暖色路灯，海面倒影，城市天际线，电影感，高清',
  negative: '低清晰度，变形，文字，水印',
  out: 'out/z-image-zh.png',
  width: 512,
  height: 512,
  steps: 8,
  seed: 20261218,
}, { settings, workspace: ws }).then(r => {
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}).catch(e => {
  console.error(e && e.stack || e);
  process.exit(1);
});
