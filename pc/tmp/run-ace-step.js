'use strict';
const fs = require('fs');
const path = require('path');
const tool = require('D:/codeagent/pc/tools/music_generate.js');
const settings = JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Roaming/AICoder/settings.json', 'utf8'));
const ws = 'D:/codeagent/tmp/p0-035-clean';
fs.mkdirSync(path.join(ws, 'out'), { recursive: true });
tool.run({
  prompt: '温暖钢琴加轻柔弦乐，纯音乐，舒缓，适合夜晚',
  path: 'out/ace-step-zh.wav',
  duration: 8,
  steps: 12,
  threads: 8,
}, { settings, workspace: ws }).then(r => {
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}).catch(e => {
  console.error(e && e.stack || e);
  process.exit(1);
});
