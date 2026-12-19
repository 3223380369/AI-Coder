'use strict';

// 启动装配检查：main.js 里调用了某个模块的方法，就必须真的 require 过它。
// 真实踩过的坑：加了 receipts.configure(...) 却漏写 require，启动直接抛 ReferenceError，
// 窗口一个都建不出来，只在控制台留一句 UnhandledPromiseRejection。

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

// 顶部 require 得到的名字
const required = new Set();
for (const m of main.matchAll(/const\s+([A-Za-z_$][\w$]*)\s*=\s*require\(/g)) required.add(m[1]);

// 这些是 electron / node 内置或全局，不用 require 到局部名
const globals = new Set([
  'app', 'BrowserWindow', 'ipcMain', 'dialog', 'shell', 'clipboard', 'Menu', 'Tray',
  'nativeImage', 'session', 'screen', 'Notification', 'globalShortcut', 'powerMonitor',
  'process', 'console', 'JSON', 'Math', 'Object', 'Array', 'String', 'Number', 'Promise',
  'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Buffer',
]);

const missing = new Set();
for (const m of main.matchAll(/(?:^|[\s(,{=])([A-Za-z_$][\w$]*)\.(configure|prune|reapStaleEngines|start)\(/g)) {
  const name = m[1];
  if (globals.has(name) || required.has(name)) continue;
  // 局部变量/参数（如 supervisor.start 的对象调用）会在这里被误判，逐个人工排除：名字出现在赋值左侧
  const assigned = new RegExp('(?:const|let|var)\\s+' + name + '\\s*=').test(main);
  if (assigned) continue;
  missing.add(name);
}
assert.deepStrictEqual([...missing], [], 'main.js 调用了没 require 的模块: ' + [...missing].join(', '));

console.log('main-wiring PASS：启动装配引用齐全');
