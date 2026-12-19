'use strict';

// 进程哨兵（启动侧）：主进程被强杀时，llama-server / audiocpp / sd 可能变成孤儿，
// 继续占着内存和文件锁，导致下一次启动或别的程序分配不到提交内存。
// 启动时只清理“可执行文件就在本程序 runtime 目录里”的残留进程，不碰别人的同名程序。

const { execFile } = require('child_process');
const { ENGINE_NAMES, belongsToRuntime } = require('./engine-paths');

function listEngineProcesses() {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve([]);
    const names = ENGINE_NAMES.map(n => `Name='${n}'`).join(' OR ');
    const script = `$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process -Filter "${names}" | Select-Object ProcessId,Name,ExecutablePath | ConvertTo-Json -Compress`;
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15000 }, (err, stdout) => {
      if (err || !stdout) return resolve([]);
      try {
        const raw = JSON.parse(stdout);
        const rows = Array.isArray(raw) ? raw : [raw];
        resolve(rows.map(r => ({ pid: Number(r.ProcessId) || 0, name: r.Name || '', exe: r.ExecutablePath || '' })).filter(r => r.pid));
      } catch (_) { resolve([]); }
    });
  });
}

// 返回被清理的进程列表；任何异常都不影响主程序启动
async function reapStaleEngines(runtimeDirs) {
  const dirs = (runtimeDirs || []).filter(Boolean);
  if (!dirs.length) return [];
  const rows = await listEngineProcesses();
  const killed = [];
  for (const row of rows) {
    if (!belongsToRuntime(row.exe, dirs)) continue;
    try {
      process.kill(row.pid);
      killed.push({ pid: row.pid, name: row.name, exe: row.exe });
    } catch (_) {}
  }
  return killed;
}

module.exports = { reapStaleEngines, belongsToRuntime, ENGINE_NAMES };
