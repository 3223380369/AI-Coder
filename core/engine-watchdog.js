'use strict';

// 独立看门进程：以 ELECTRON_RUN_AS_NODE 方式运行，只做一件事——
// 盯着主进程的 PID，主进程消失（被强杀、崩溃）后立刻清掉它留下的推理/音频/扩散进程，不等下一次启动。
// 判断依据是“引擎的父进程已经不存在”，所以用户重新打开程序后，新实例起的引擎不会被误杀。
// 注意：这个文件由纯 Node 执行，不能 require electron 或应用内模块。

const { execFile } = require('child_process');
const { ENGINE_NAMES, belongsToRuntime } = require('./engine-paths');

const parentPid = Number(process.argv[2] || 0);
const dirs = String(process.argv[3] || '').split('|').filter(Boolean);
const POLL_MS = 2000;
const MAX_LIFE_MS = 24 * 60 * 60 * 1000;

function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (_) { return false; }
}

function query() {
  return new Promise(resolve => {
    const filter = ENGINE_NAMES.map(n => `Name='${n}'`).join(' OR ');
    const script = `$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process -Filter "${filter}" | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath | ConvertTo-Json -Compress`;
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15000 }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      try {
        const raw = JSON.parse(stdout);
        const rows = Array.isArray(raw) ? raw : [raw];
        resolve(rows.map(r => ({
          pid: Number(r.ProcessId) || 0,
          ppid: Number(r.ParentProcessId) || 0,
          name: r.Name || '',
          exe: r.ExecutablePath || '',
        })).filter(r => r.pid));
      } catch (_) { resolve([]); }
    });
  });
}

async function sweep() {
  if (!dirs.length) return [];
  const rows = await query();
  const killed = [];
  for (const row of rows) {
    if (!belongsToRuntime(row.exe, dirs)) continue;
    // 父进程还活着说明是当前（或新开的）实例自己的引擎，不能动。
    if (alive(row.ppid)) continue;
    try { process.kill(row.pid); killed.push(row.pid); } catch (_) {}
  }
  return killed;
}

const startedAt = Date.now();
const timer = setInterval(async () => {
  if (Date.now() - startedAt > MAX_LIFE_MS) { clearInterval(timer); process.exit(0); }
  if (alive(parentPid)) return;
  clearInterval(timer);
  try { await sweep(); } catch (_) {}
  process.exit(0);
}, POLL_MS);
