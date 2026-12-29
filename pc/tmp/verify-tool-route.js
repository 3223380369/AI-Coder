'use strict';
// 验证工具路由：点名“代码子任务”时，code_task 必须真的出现在模型可见的工具列表里。
const fs = require('fs');
const path = require('path');
const cat = require('../core/tool-catalog');

const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const cases = [
  '请用代码子任务，帮我写一个小程序：在屏幕上依次打印一到十，每个数字一行，保存到工作区。',
  '帮我写个贪吃蛇小游戏',
  '你好',
];
const out = { toolSchemaLimit: settings.toolSchemaLimit, cases: [] };
for (const q of cases) {
  const schemas = cat.selectToolSchemas(settings, q, [], q);
  const names = schemas.map(s => s.function && s.function.name);
  out.cases.push({ query: q, count: names.length, names, hasCodeTask: names.includes('code_task') });
}
console.log(JSON.stringify(out, null, 2));
