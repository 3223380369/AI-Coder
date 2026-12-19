'use strict';

// 启动一个独立看门进程守着主进程。主进程被强杀时，看门进程会立刻清掉本轮遗留的引擎进程。
// 只启动一次；打包版用 ELECTRON_RUN_AS_NODE 让同一个可执行文件以纯 Node 方式跑看门脚本。

const path = require('path');
const { spawn } = require('child_process');

let started = false;

function start(runtimeDirs, options) {
  const opts = options || {};
  if (started) return false;
  if (process.platform !== 'win32') return false;
  const dirs = (runtimeDirs || []).filter(Boolean);
  if (!dirs.length) return false;
  started = true;
  try {
    const script = path.join(__dirname, 'engine-watchdog.js');
    const child = spawn(process.execPath, [script, String(process.pid), dirs.join('|')], {
      env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    if (typeof opts.onStart === 'function') opts.onStart(child.pid);
    return true;
  } catch (e) {
    started = false;
    if (typeof opts.onError === 'function') opts.onError(e);
    return false;
  }
}

module.exports = { start };
