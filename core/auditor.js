'use strict';

// 独立审计器：只认磁盘事实和真实命令退出码。
// 编排器不把“执行子智能体自己说通过了”当成完成证据，写完后再做一次快照对比和验收。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const runProject = require('../tools/run_project');

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'build', 'out', 'target', 'vendor',
  '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache',
  '.gradle', '.idea', '.vscode', '.next', '.nuxt', 'coverage',
]);

const TRACK_EXT = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.java', '.kt', '.kts',
  '.cs', '.go', '.rs', '.c', '.cc', '.cpp', '.h', '.hpp', '.php', '.rb',
  '.swift', '.lua', '.vue', '.svelte', '.json', '.md', '.txt', '.yml', '.yaml',
  '.toml', '.xml', '.html', '.htm', '.css', '.scss', '.sql', '.sh', '.bat', '.ps1',
]);

function relOf(root, abs) {
  return path.relative(root, abs).replace(/\\/g, '/');
}

function tracked(name) {
  if (/\.bak-\d+$/i.test(name)) return false;
  if (/\.bak$/i.test(name)) return false;
  return TRACK_EXT.has(path.extname(name).toLowerCase());
}

function walk(root, maxFiles) {
  const out = [];
  const limit = Math.max(1, Number(maxFiles) || 5000);
  const stack = [root];
  while (stack.length && out.length < limit) {
    const dir = stack.pop();
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of ents) {
      if (out.length >= limit) break;
      if (e.name === '.' || e.name === '..') continue;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(path.join(dir, e.name));
        continue;
      }
      if (!e.isFile() || !tracked(e.name)) continue;
      out.push(path.join(dir, e.name));
    }
  }
  return out;
}

// 快照记录路径、大小、mtime 和 ctime；内容哈希在审计阶段只对变化文件计算，避免全仓库读盘。
function snapshot(workspace, opts) {
  const root = path.resolve(workspace || '.');
  const map = new Map();
  for (const abs of walk(root, opts && opts.maxFiles)) {
    try {
      const st = fs.statSync(abs);
      map.set(relOf(root, abs), { size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs });
    } catch (_) {}
  }
  return map;
}

function diff(before, after) {
  const a = before instanceof Map ? before : new Map(Object.entries(before || {}));
  const b = after instanceof Map ? after : new Map(Object.entries(after || {}));
  const out = [];
  for (const [rel, cur] of b) {
    const prev = a.get(rel);
    if (!prev) out.push({ path: rel, change: 'added', size: cur.size });
    else if (prev.size !== cur.size || prev.mtimeMs !== cur.mtimeMs || prev.ctimeMs !== cur.ctimeMs) out.push({ path: rel, change: 'modified', size: cur.size });
  }
  for (const [rel, prev] of a) {
    if (!b.has(rel)) out.push({ path: rel, change: 'deleted', size: prev.size });
  }
  return out.sort((x, y) => x.path.localeCompare(y.path));
}

function sha256File(abs) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  } catch (_) {
    return '';
  }
}

function withHashes(workspace, changed) {
  const root = path.resolve(workspace || '.');
  return (changed || []).map(x => Object.assign({}, x, {
    sha256: x.change === 'deleted' ? '' : sha256File(path.join(root, x.path)),
  }));
}

function detectAcceptance(workspace, text, settings) {
  const root = path.resolve(workspace || '.');
  const explicit = String(text || '').match(/`([^`\n]{2,200})`/);
  if (explicit) {
    return { task: 'custom', command: explicit[1].trim(), stack: '文本显式命令', reason: '任务里反引号命令' };
  }
  for (const task of ['test', 'build', 'typecheck', 'lint']) {
    try {
      const d = runProject.detect(root, task, {});
      if (d && d.command) return { task, command: d.command, stack: d.stack, reason: d.reason };
    } catch (_) {}
  }
  return { task: '', command: '', stack: '', reason: '' };
}

function commandFor(root, task, command) {
  if (command) return { task: 'custom', command };
  for (const t of [task || 'test', 'test', 'build', 'typecheck', 'lint', 'run']) {
    if (!t) continue;
    try {
      const d = runProject.detect(root, t, {});
      if (d && d.command) return { task: t, command: d.command };
    } catch (_) {}
  }
  return null;
}

async function runCommand(ctx, task, command) {
  const settings = (ctx && ctx.settings) || {};
  const workspace = (ctx && ctx.workspace) || '.';
  if (!settings.allowCodeExec) {
    return {
      ok: false, command: command || '', code: null,
      output: '审计验收需要真实执行命令，但设置里没有启用“允许沙盒执行项目与代码”。',
    };
  }
  const r = await runProject.run({
    task: task || 'custom',
    command: command || undefined,
    timeout_sec: Number(settings.testTimeoutSec) || 900,
  }, { settings, workspace });
  return {
    ok: !!r.ok,
    command: String(r.command || command || ''),
    code: r.code == null ? null : r.code,
    output: String(r.output || ''),
    stack: r.stack || '',
    changed: r.changed || [],
  };
}

// 没有项目清单时，至少对本次真实改动的代码做语法级验收；仍然要求命令退出码为 0。
async function fallbackVerify(ctx, changed) {
  const root = path.resolve((ctx && ctx.workspace) || '.');
  const files = (changed || []).filter(x => x.change !== 'deleted').map(x => x.path);
  const commands = [];
  for (const rel of files) {
    const ext = path.extname(rel).toLowerCase();
    if (['.js', '.mjs', '.cjs'].includes(ext)) commands.push('node --check "' + rel.replace(/\\/g, '/') + '"');
    else if (ext === '.json') commands.push('node -e "JSON.parse(require(\'fs\').readFileSync(\'' + rel.replace(/'/g, "\\'") + '\',\'utf8\'))"');
    else if (ext === '.py') commands.push('python -m py_compile "' + rel.replace(/\\/g, '/') + '"');
  }
  if (!commands.length) {
    return { ok: false, command: '', code: null, output: '本次改动没有可执行的语法/项目验收命令，不能判定完成。' };
  }
  const lines = [];
  for (const command of commands.slice(0, 20)) {
    const r = await runCommand({ settings: (ctx && ctx.settings) || {}, workspace: root }, 'custom', command);
    lines.push('命令：' + command + '\n退出码：' + r.code + '\n' + String(r.output || '').slice(-1200));
    if (!r.ok) return { ok: false, command, code: r.code, output: lines.join('\n\n') };
  }
  return { ok: true, command: commands[0], code: 0, output: lines.join('\n\n') };
}

async function audit(opts) {
  const workspace = path.resolve((opts && opts.workspace) || '.');
  const before = opts && opts.before;
  const after = (opts && opts.after) || snapshot(workspace);
  const changed = withHashes(workspace, diff(before, after));
  const expected = Array.isArray(opts && opts.expectedFiles) ? opts.expectedFiles : [];
  const missing = expected.filter(rel => {
    try { return !fs.existsSync(path.join(workspace, rel)); } catch (_) { return true; }
  });
  const pick = commandFor(workspace, opts && opts.task, opts && opts.command);
  let verification;
  if (pick && pick.command) verification = await runCommand({ settings: opts.settings, workspace }, pick.task, pick.command);
  else verification = await fallbackVerify({ settings: opts.settings, workspace }, changed);
  const ok = changed.length > 0 && missing.length === 0 && !!verification.ok;
  const facts = [
    '真实改动文件：' + (changed.length ? changed.map(x => x.change + ' ' + x.path).join('；') : '无'),
    '验收命令：' + (verification.command || '无') + '（退出码 ' + (verification.code == null ? '无' : verification.code) + '）',
    '验收结论：' + (verification.ok ? '通过' : '未通过'),
  ];
  if (missing.length) facts.push('缺失预期文件：' + missing.join('、'));
  return { ok, changed, missing, verification, facts };
}

module.exports = { snapshot, diff, withHashes, detectAcceptance, commandFor, audit, runCommand, fallbackVerify, SKIP_DIRS, TRACK_EXT };
