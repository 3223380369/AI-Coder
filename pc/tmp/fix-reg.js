'use strict';
// 按新规则重新登记三份运行时（Windows 的 python、Linux 的 python 与 node），带相对路径。
const fs = require('fs');
const path = require('path');
const settings = JSON.parse(fs.readFileSync(path.join(process.env.APPDATA, 'AICoder', 'settings.json'), 'utf8'));
const rt = require('../core/runtimes');

rt.unregister('python', settings);
rt.unregister('node', settings);

rt.register('python', { dir: 'D:\\codeagent\\pc\\runtime\\win-python', platform: 'win', exe: 'python.exe', version: 'Python 3.12.7' }, settings);
rt.register('python', { dir: 'D:\\codeagent\\pc\\runtime\\linux-python', platform: 'linux', bin: 'python/bin', exe: 'python3', version: 'Python 3.12.16' }, settings);
rt.register('node', { dir: 'D:\\codeagent\\pc\\runtime\\linux-node', platform: 'linux', bin: 'node-v22.23.2-linux-x64/bin', exe: 'node', version: 'v22.23.2' }, settings);

console.log(JSON.stringify(rt.load(settings), null, 2));
console.log('linux=' + JSON.stringify(rt.binDirs(settings, 'linux')));
console.log('win=' + JSON.stringify(rt.binDirs(settings, 'win')));
