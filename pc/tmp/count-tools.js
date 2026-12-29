'use strict';
// 真实点一遍当前项目到底有多少件工具：核心 + 扩展，按名字去重。
const fs = require('fs');
const path = require('path');
const toolbox = require('../core/toolbox');
const catalog = require('../core/tool-catalog');

const core = catalog.TOOL_SCHEMAS.map(s => s.function.name);
const extras = (toolbox.schemas() || []).map(s => s.function.name);
const all = [...new Set([...core, ...extras])];

console.log('核心工具 ' + core.length + '：' + core.join('、'));
console.log('扩展工具 ' + extras.length + '：' + extras.join('、'));
console.log('合计（去重）' + all.length);
console.log('全名单：' + all.join('、'));
