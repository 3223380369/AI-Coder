'use strict';

// 进程哨兵（启动侧）：主进程被强杀时，llama-server / audiocpp / sd 可能变成孤儿，
// 继续占着内存和文件锁，导致下一次启动或别的程序分配不到提交内存。
// 只清理“可执行文件在本程序 runtime 目录里、且父进程已经不在了”的进程：
// 父进程还活着说明是另一个正在运行的实例，动了就会把别人的模型拽下来。
// 真正的清扫实现在 engine-sweep，看门进程用的是同一份，避免两处判断不一致。

const { sweepOrphans, listEngines } = require('./engine-sweep');
const { ENGINE_NAMES, belongsToRuntime } = require('./engine-paths');

function listEngineProcesses() {
  return listEngines();
}

// 返回被清理的进程列表；任何异常都不影响主程序启动
async function reapStaleEngines(runtimeDirs) {
  const dirs = (runtimeDirs || []).filter(Boolean);
  if (!dirs.length) return [];
  try {
    return await sweepOrphans(dirs, { protectPid: process.pid, skipAliveParent: true });
  } catch (_) {
    return [];
  }
}

module.exports = { reapStaleEngines, listEngineProcesses, belongsToRuntime, ENGINE_NAMES };
