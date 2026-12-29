const path = require('path');
const toolbox = require('D:/codeagent/pc/core/toolbox.js');
const list = toolbox.reload();
console.log('注册工具数: ' + list.length);
const out = list.map(t => ({ n: t.name, p: Object.keys((t.parameters && t.parameters.properties) || {}), r: ((t.parameters && t.parameters.required) || []) }));
require('fs').writeFileSync('D:/codeagent/pc/tmp/fullcheck/schemas.json', JSON.stringify(out, null, 1));
for (const t of out) console.log(t.n + ' | 必填: ' + (t.r.join(',') || '无') + ' | 可选: ' + t.p.filter(x => !t.r.includes(x)).join(','));
