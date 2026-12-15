'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');

function literals(src, re) {
  const out = new Set();
  for (const m of src.matchAll(re)) out.add(m[1]);
  return out;
}

const handlers = literals(main, /ipcMain\.handle\('([^']+)'/g);
const invokes = literals(renderer, /invoke\('([^']+)'/g);
const sends = literals(main, /webContents\.send\('([^']+)'/g);
const listens = literals(renderer, /\.on\('([^']+)'/g);
const allowedMatch = preload.match(/const allowed = \[([^\]]+)\]/);
assert.ok(allowedMatch, 'preload 必须显式声明允许接收的事件通道');
const allowed = new Set(allowedMatch[1].split(',').map(x => x.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean));

const missingHandlers = [...invokes].filter(x => !handlers.has(x));
assert.deepStrictEqual(missingHandlers, [], 'renderer 调用了不存在的 IPC handler: ' + missingHandlers.join(', '));

const missingEvents = [...listens].filter(x => !sends.has(x) || !allowed.has(x));
assert.deepStrictEqual(missingEvents, [], 'renderer 监听了主进程未发送或 preload 未允许的事件: ' + missingEvents.join(', '));

const unusedSends = [...sends].filter(x => !listens.has(x));
assert.deepStrictEqual(unusedSends, [], '主进程推送了 renderer 没有监听的事件: ' + unusedSends.join(', '));

console.log('IPC 契约检查通过：' + handlers.size + ' 个 handler，' + invokes.size + ' 个调用，' + sends.size + ' 个事件');
