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
  // 内置一套 Unix 常用命令（cp、mv、rm、ls、cat、grep、sed、awk、tar、find…）：
  // 模型写命令时习惯用这些，Windows 本来一条都没有，会一直报“不是内部或外部命令”。
  // 与其每次现场翻译，不如把工具链直接配进运行环境，让命令原样能跑。
  try {
    const unixDir = path.join(__dirname, '..', 'runtime', 'busybox');
    if (fs.existsSync(path.join(unixDir, 'cp.exe')) && !e.PATH.toLowerCase().includes(unixDir.toLowerCase())) {
      e.PATH = unixDir + path.delimiter + e.PATH;
    }
  } catch (_) {}
  // 外部常用工具（版本控制、代码搜索、按名找文件、结构化数据处理、压缩、
  // 文档转换、包管理器等）各自一个子目录放着，全部加进 PATH。
  // 这样模型写命令时不用关心它们在哪个文件夹，也不会因为同名文件互相覆盖。
  try {
    const toolsDir = path.join(__dirname, '..', 'runtime', 'tools');
    if (fs.existsSync(toolsDir)) {
      const add = [];
      for (const d of fs.readdirSync(toolsDir, { withFileTypes: true })) {
        if (!d.isDirectory() || d.name === '_pkg') continue;
        const p = path.join(toolsDir, d.name);
        add.push(p);
        for (const sub of ['cmd', 'bin', path.join('mingw64', 'bin')]) {
          const q = path.join(p, sub);
          try { if (fs.existsSync(q)) add.push(q); } catch (_) {}
        }
      }
      // 倒序插到最前面，最终顺序与 add 一致
      for (let i = add.length - 1; i >= 0; i--) {
        const p = add[i];
        if (!e.PATH.toLowerCase().includes(p.toLowerCase())) e.PATH = p + path.delimiter + e.PATH;
      }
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
