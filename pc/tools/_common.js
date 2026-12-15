'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', '__pycache__', '.cache',
  '.next', '.nuxt', '.output', 'target', 'vendor', '.venv', 'venv', 'coverage', '.idea', '.gradle', '.mvn']);

function inside(ws, p) {
  const root = path.resolve(ws || '.');
  const full = path.resolve(root, String(p || ''));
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
        env: Object.assign({}, process.env, opts.env || {}),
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
        if (process.platform === 'win32') spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        else child.kill('SIGKILL');
      } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} }
    }, timeout);
    child.stdout.on('data', d => { stdout = (stdout + d.toString()).slice(-cap * 2); });
    child.stderr.on('data', d => { stderr = (stderr + d.toString()).slice(-cap * 2); });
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
