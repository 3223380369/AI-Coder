'use strict';
// 看登记表和“容器该挂哪些目录”到底返回什么。
const fs = require('fs');
const path = require('path');
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const rt = require('../core/runtimes');
console.log('root=' + rt.rootDir(settings));
console.log('reg=' + JSON.stringify(rt.load(settings), null, 2));
console.log('binDirs(linux)=' + JSON.stringify(rt.binDirs(settings, 'linux'), null, 2));
console.log('binDirs(win)=' + JSON.stringify(rt.binDirs(settings, 'win'), null, 2));
