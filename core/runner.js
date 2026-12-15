'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

function nodeBin() {
  // 打包后 process.execPath 是 AI码匠.exe；加 ELECTRON_RUN_AS_NODE=1 后它就是 Node
  return process.execPath;
}

function cleanStderr(text) {
  return String(text || '').split(/\r?\n/).filter(line => {
    if (/crashpad|registration_protocol_win|TransactionName|NamedPipe|Invoke\s|chrome_elf|third_party\\crashpad/i.test(line)) return false;
    if (/^\s*\(0x[0-9a-f]+\)\s*$/i.test(line)) return false;
    return true;
  }).join('\n').trim();
}

function runNodeFile(file, cwd, timeout) {
  return new Promise((resolve) => {
    const child = spawn(nodeBin(), [file], {
      cwd: cwd || process.cwd(),
      windowsHide: true,
      env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        else child.kill('SIGKILL');
      } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} }
      out += '\n[已超时，进程被终止]';
    }, Math.max(1000, Number(timeout) || 30000));
    child.stdout.on('data', d => { out += d.toString(); if (out.length > 400000) out = out.slice(0, 400000); });
    child.stderr.on('data', d => { err += d.toString(); if (err.length > 400000) err = err.slice(0, 400000); });
    child.on('error', e => { err += '\n' + e.message; });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, output: (out + (err ? '\n[stderr]\n' + cleanStderr(err) : '')).trim() });
    });
  });
}

async function runJs(code, cwd, timeout) {
  const dir = path.join(os.tmpdir(), 'aicoder-run');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'snippet-' + Date.now() + '.js');
  fs.writeFileSync(file, String(code || ''), 'utf8');
  const r = await runNodeFile(file, cwd, timeout);
  try { fs.unlinkSync(file); } catch (_) {}
  return r;
}

async function runCommand(cmd, cwd, timeout, opts) {
  const guard = guardCommand(cmd, cwd, opts || {});
  if (!guard.ok) return { ok: false, code: -1, output: guard.error };
  return new Promise((resolve) => {
    // cmd /s /c 会剥掉最外层一对引号；把整条命令再包一层并禁止 Node 二次转义，
    // 否则 node -e "..." / python -c "..." 里的引号会被当成字面量，出现“退出码 0 但没输出”。
    const child = spawn('cmd.exe', ['/d', '/s', '/c', '"' + guard.command + '"'], {
      cwd: cwd || process.cwd(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      windowsVerbatimArguments: true,
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        else child.kill('SIGKILL');
      } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} }
      out += '\n[已超时，进程被终止]';
    }, Math.max(1000, Number(timeout) || 60000));
    child.stdout.on('data', d => { out += d.toString(); if (out.length > 400000) out = out.slice(0, 400000); });
    child.stderr.on('data', d => { err += d.toString(); if (err.length > 400000) err = err.slice(0, 400000); });
    child.on('error', e => { err += '\n' + e.message; });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, output: (out + (err ? '\n[stderr]\n' + err : '')).trim() });
    });
  });
}

// Windows 下的等价沙箱：限制工作区目录、拦截系统级破坏命令、限制超时
const DANGEROUS = [
  /\bformat(\.com)?\s+[a-z]:/i, /\bdiskpart\b/i, /\bbcdedit\b/i, /\bvssadmin\b/i,
  /\bshutdown\b/i, /\brestart-computer\b/i, /\breg\s+(add|delete|import)\b/i,
  /\b(sc|net)\s+(delete|stop|config)\b/i, /\bwmic\s+.*\bdelete\b/i,
  /\b(cipher\s+\/w|takeown\s+\/f|icacls\s+[a-z]:\\\s+\/reset)\b/i,
  /\b(del|erase)\s+\/[sq]\s+[a-z]:\\/i, /\b(rmdir|rd)\s+\/[sq]\s+[a-z]:\\/i,
  /\brm\s+-rf\s+\/(\s|$)/i, /\bRemove-Item\b[\s\S]*-Recurse[\s\S]*[a-z]:\\/i,
];

function guardCommand(cmd, cwd, opts) {
  const command = String(cmd || '').trim();
  if (!command) return { ok: false, error: '命令为空' };
  if (command.length > 6000) return { ok: false, error: '命令过长，已拒绝' };
  for (const re of DANGEROUS) {
    if (re.test(command)) return { ok: false, error: '命令命中危险操作拦截：' + command.slice(0, 80) };
  }
  if (opts && opts.agent) {
    const root = path.resolve(cwd || process.cwd());
    const insideRoot = (p) => {
      const abs = path.resolve(p);
      if (process.platform === 'win32') {
        const a = abs.toLowerCase();
        const r = root.toLowerCase();
        return a === r || a.startsWith(r + path.sep);
      }
      return abs === root || abs.startsWith(root + path.sep);
    };
    const exePaths = command.match(/[A-Za-z]:\\[^\s"'|&<>]+/g) || [];
    for (const p of exePaths) {
      const clean = p.replace(/[),;]+$/, '');
      if (!insideRoot(clean)) {
        return { ok: false, error: '智能体命令只能访问工作区内的路径：' + clean };
      }
    }
    if (/(^|[\s"'&|])\.\.[\\/]/.test(command)) return { ok: false, error: '智能体命令不能向上跳出工作区' };
  }
  return { ok: true, command };
}

module.exports = { runJs, runCommand, runNodeFile, guardCommand };
