'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const winproc = require('../core/winproc');
const text = require('../core/text');

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', '__pycache__', '.cache',
  '.next', '.nuxt', '.output', 'target', 'vendor', '.venv', 'venv', 'coverage', '.idea', '.gradle', '.mvn']);

// 只做路径归属判断。opts.allowOutside=true 时，绝对路径且真实存在的文件可以当作“只读输入”使用，
// 例如用户刚生成的图片在临时目录、桌面上的截图、下载文件夹里的音频；写和删仍然只能在工区里。
function inside(ws, p, opts) {
  const raw = String(p || '');
  const root = path.resolve(ws || '.');
  if (opts && opts.allowOutside && raw && path.isAbsolute(raw)) {
    const abs = path.resolve(raw);
    if (fs.existsSync(abs)) return abs;
  }
  const full = path.resolve(root, raw);
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error('路径必须在工作区内：' + p);
  return full;
}

function walk(dir, opts) {
  opts = opts || {};
  const limit = Number(opts.limit) === 0 ? Infinity : Math.max(1, Number(opts.limit) || 2000);
  const maxDepth = Math.max(1, Number(opts.depth) || 16);
  const out = [];
  const seen = new Set();
  function visit(d, depth) {
    if (out.length >= limit || depth > maxDepth) return;
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    ents.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    for (const e of ents) {
      if (out.length >= limit) return;
      if (e.name.startsWith('.') && e.name !== '.env.example') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) visit(p, depth + 1); continue; }
      if (!e.isFile()) continue;
      let real = p;
      try { real = fs.realpathSync(p); } catch (_) {}
      if (seen.has(real)) continue;
      seen.add(real);
      out.push(p);
    }
  }
  visit(path.resolve(dir), 0);
  return out;
}

function run(file, args, opts) {
  opts = opts || {};
  const timeout = Math.max(1, Number(opts.timeout) || 120) * 1000;
  const cap = Math.max(1000, Number(opts.cap) || 24000);
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(file, args || [], {
        cwd: opts.cwd,
        windowsHide: true,
        env: winproc.ensureWindowsEnv(Object.assign({}, process.env, opts.env || {})),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      return resolve({ ok: false, code: -1, error: e.message, stdout: '', stderr: '' });
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        winproc.killTree(child.pid);
      } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} }
    }, timeout);
    child.stdout.on('data', d => { stdout = (stdout + text.decodeChunk(d)).slice(-cap * 2); });
    child.stderr.on('data', d => { stderr = (stderr + text.decodeChunk(d)).slice(-cap * 2); });
    child.on('error', e => {
      clearTimeout(timer);
      resolve({ ok: false, code: -1, error: e.message, stdout, stderr });
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({
        ok: !timedOut && code === 0,
        code,
        timedOut,
        stdout: stdout.slice(-cap),
        stderr: stderr.slice(-cap),
      });
    });
  });
}

function tail(s, n) {
  const lines = String(s || '').split(/\r?\n/).filter(Boolean);
  return lines.slice(-(n || 8)).join('\n');
}

module.exports = { inside, walk, run, tail };
