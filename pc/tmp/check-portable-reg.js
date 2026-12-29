'use strict';
// 模拟便携实例的运行位置，确认运行时目录能被正确解析（换机后不依赖 D 盘）。
const fs = require('fs');
const path = require('path');
const portApp = 'C:\\Users\\Administrator\\AppData\\Local\\Temp\\3NjIOswS6iQn8RZHFvKPFO2kcS5\\resources\\app';
process.resourcesPath = path.dirname(portApp); // ...\resources
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const rt = require(path.join(portApp, 'core', 'runtimes.js'));
console.log('root=' + rt.rootDir(settings));
console.log('linux=' + JSON.stringify(rt.binDirs(settings, 'linux')));
console.log('win=' + JSON.stringify(rt.binDirs(settings, 'win')));
