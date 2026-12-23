'use strict';

// 引擎进程的统一清扫实现。
// 原来“启动清理”和“看门进程”各写一份 PowerShell 查询：用的名单相同，判断逻辑却不同——
// 启动清理不看父进程是否还活着，只要可执行文件在本程序 runtime 目录里就杀。
// 手动开第二个实例时，它会先把第一个实例正在用的引擎杀掉，表现为“模型突然掉线、端口被占”。
// 现在两边共用这一份：查询带上父进程号，父进程还活着就不动。

const { execFile } = require('child_process');
const { ENGINE_NAMES, belongsToRuntime } = require('./engine-paths');

function alive(pid) {
  const n = Number(pid) || 0;
  if (!n) return false;
  try { process.kill(n, 0); return true; } catch (_) { return false; }
}

// 列出本机所有引擎进程（名字限定在已知引擎名单里，不扫全表）。
function listEngines() {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve([]);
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

// 清掉“属于本程序运行时、且父进程已经不在了”的引擎进程。
// opts.protectPid：本进程号，永远不动自己的引擎。
// opts.skipAliveParent 默认开着：父进程还活着，说明是另一个正在运行的实例，不能碰。
async function sweepOrphans(runtimeDirs, opts) {
  const o = opts || {};
  const dirs = (runtimeDirs || []).filter(Boolean);
  if (!dirs.length) return [];
  const self = Number(o.protectPid) || 0;
  const skipAliveParent = o.skipAliveParent !== false;
  const rows = await listEngines();
  const killed = [];
  for (const row of rows) {
    if (self && row.pid === self) continue;
    if (!belongsToRuntime(row.exe, dirs)) continue;
    if (skipAliveParent && row.ppid && alive(row.ppid)) continue;
    try {
      process.kill(row.pid);
      killed.push({ pid: row.pid, ppid: row.ppid, name: row.name, exe: row.exe });
    } catch (_) {}
  }
  return killed;
}

module.exports = { listEngines, sweepOrphans, alive };
