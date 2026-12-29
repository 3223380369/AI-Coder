'use strict';
const tb = require('D:/codeagent/pc/core/toolbox.js');
const labels = require('D:/codeagent/pc/core/tool-labels.js');

(async () => {
  const all = await tb.all();
  const list = Array.isArray(all) ? all : Object.values(all);
  const map = labels.TOOL_LABELS;
  const rows = [];
  let 缺描述 = 0, 缺参数 = 0, 缺中文 = 0;
  list.forEach(t => {
    const name = t.name || t.function?.name || t.id;
    const desc = t.description || t.function?.description || '';
    const params = t.parameters || t.function?.parameters;
    if (!desc) 缺描述++;
    if (!params) 缺参数++;
    const zh = map[name];
    if (!zh) 缺中文++;
    rows.push(name + (zh ? '｜' + (typeof zh === 'string' ? zh : (zh.label || '')) : '｜（无中文）'));
  });
  console.log('总数 ' + list.length + ' ｜缺描述 ' + 缺描述 + ' ｜缺参数 ' + 缺参数 + ' ｜缺中文名 ' + 缺中文);
  console.log(rows.join('\n'));
})().catch(e => console.log('异常 ' + e.message));

