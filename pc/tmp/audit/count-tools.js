'use strict';
// 只读统计：注册了多少个工具、分了哪些类、中文名有没有缺。
const tb = require('D:/codeagent/pc/core/toolbox.js');
const cat = require('D:/codeagent/pc/core/tool-catalog.js');

(async () => {
  const info = {};
  info.导出 = Object.keys(tb);
  try {
    if (typeof tb.list === 'function') { const l = await tb.list({}); info.工具数 = Array.isArray(l) ? l.length : typeof l; }
  } catch (e) { info.list出错 = e.message; }
  try {
    if (typeof tb.all === 'function') { const l = await tb.all(); info.all数 = Array.isArray(l) ? l.length : typeof l; }
  } catch (e) { info.all出错 = e.message; }
  info.目录类型 = typeof cat;
  info.目录导出 = cat && typeof cat === 'object' ? Object.keys(cat).slice(0, 12) : '';
  console.log(JSON.stringify(info, null, 1));
})().catch(e => console.log('异常 ' + e.message));
