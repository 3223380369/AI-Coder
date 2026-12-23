'use strict';

// 独立看门进程：以 ELECTRON_RUN_AS_NODE 方式运行，只做一件事——
// 盯着主进程的 PID，主进程消失（被强杀、崩溃）后立刻清掉它留下的推理/音频/扩散进程，不等下一次启动。
// 判断依据是“引擎的父进程已经不存在”，所以用户重新打开程序后，新实例起的引擎不会被误杀。
// 清扫逻辑与启动清理共用 core/engine-sweep，两处不再各写一套判断。
// 注意：这个文件由纯 Node 执行，不能 require electron 或应用内模块。

const { sweepOrphans, alive } = require('./engine-sweep');

const parentPid = Number(process.argv[2] || 0);
const dirs = String(process.argv[3] || '').split('|').filter(Boolean);
const POLL_MS = 2000;
const MAX_LIFE_MS = 24 * 60 * 60 * 1000;

async function sweep() {
  if (!dirs.length) return [];
  try {
    // 父进程（主进程）这时已经没了，所以“父进程还活着就不动”这条规则正好保护别的实例。
    return await sweepOrphans(dirs, { skipAliveParent: true });
  } catch (_) {
    return [];
  }
}

const startedAt = Date.now();
const timer = setInterval(async () => {
  if (Date.now() - startedAt > MAX_LIFE_MS) { clearInterval(timer); process.exit(0); }
  if (alive(parentPid)) return;
  clearInterval(timer);
  try { await sweep(); } catch (_) {}
  process.exit(0);
}, POLL_MS);
