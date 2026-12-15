'use strict';
// Windows 系统命令解析：不能假设 PATH 里一定有 taskkill/cmd.exe。
// 便携版从受限环境启动时 PATH 可能只有沙盒运行时，裸 spawn('taskkill') 会 ENOENT 并打崩主进程。
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

function systemRoot() {
  return process.env.SystemRoot || process.env.SYSTEMROOT || process.env.windir || process.env.WINDIR || 'C:\\Windows';
}

function system32() {
  return path.join(systemRoot(), 'System32');
}

function taskkillExe() {
  const p = path.join(system32(), 'taskkill.exe');
  return fs.existsSync(p) ? p : 'taskkill';
}

function cmdExe() {
  const p = path.join(system32(), 'cmd.exe');
  return fs.existsSync(p) ? p : 'cmd.exe';
}

function powershellExe() {
  const p = path.join(system32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  if (fs.existsSync(p)) return p;
  const pw = path.join(system32(), 'pwsh.exe');
  return fs.existsSync(pw) ? pw : 'powershell.exe';
}

function ensureWindowsEnv(env) {
  if (process.platform !== 'win32') return env;
  const e = env || {};
  const sys = system32();
  const root = systemRoot();
  if (!e.SystemRoot) e.SystemRoot = root;
  if (!e.SYSTEMROOT) e.SYSTEMROOT = root;
  if (!e.windir) e.windir = root;
  if (!e.WINDIR) e.WINDIR = root;
  if (!e.ComSpec && !e.COMSPEC) e.ComSpec = cmdExe();
  if (!e.PATH && !e.Path) e.PATH = sys;
  else {
    const cur = String(e.PATH || e.Path || '');
    const parts = cur.split(path.delimiter).filter(Boolean);
    if (!parts.some(p => path.resolve(p).toLowerCase() === path.resolve(sys).toLowerCase())) parts.unshift(sys);
    e.PATH = parts.join(path.delimiter);
    delete e.Path;
  }
  // 便携版内置 node/npm，放到 PATH 最前面，用户机器没装 Node 也能跑项目测试。
  try {
    const nodeDir = require('./resources').nodeBinDir();
    if (nodeDir && !e.PATH.toLowerCase().includes(nodeDir.toLowerCase())) {
      e.PATH = nodeDir + path.delimiter + e.PATH;
    }
  } catch (_) {}
  return e;
}

function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      const p = spawn(taskkillExe(), ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
      p.on('error', () => {});
    } catch (_) {}
    return;
  }
  try { process.kill(Number(pid), 'SIGKILL'); } catch (_) {}
}

module.exports = { systemRoot, system32, taskkillExe, cmdExe, powershellExe, ensureWindowsEnv, killTree };
