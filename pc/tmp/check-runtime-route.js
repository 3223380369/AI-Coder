'use strict';
// 验证：说到“缺解释器 / 补齐运行时”时，补齐运行时的工具必须出现在模型可见列表里。
const fs = require('fs');
const path = require('path');
const cat = require('../core/tool-catalog');

const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const cases = [
  '沙盒里报 python: not found，帮我补齐运行时',
  '容器里缺 node，装一下运行环境',
  '这个脚本跑不了，说找不到解释器',
  '请用代码子任务写个脚本',
];
for (const q of cases) {
  const names = cat.selectToolSchemas(settings, q, [], q).map(s => s.function && s.function.name);
  console.log(JSON.stringify({ q, count: names.length, first: names[0], pos: names.indexOf('runtime_bootstrap'), hasBootstrap: names.includes('runtime_bootstrap') }));
}

