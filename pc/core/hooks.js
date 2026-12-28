'use strict';

// 确定性生命周期钩子：把“提示词里的建议”变成每次都会执行的代码。
// 设计参考 2026 年主流 harness 的 PreToolUse / PostToolUse / Stop 事件，
// 但只做本地最小实现：工作区 hooks.json 配置，stdin 传 JSON，退出码 2 阻止。
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const store = require('./store');

const EVENTS = new Set(['PreToolUse', 'PostToolUse', 'Stop']);
const MAX_CAPTURE = 200 * 1024;

function configPath(workspace) {
  return path.join(path.resolve(workspace || '.'), 'hooks.json');
}

function load(workspace) {
  const p = configPath(workspace);
  if (!fs.existsSync(p)) return null;
  try {
    const cfg = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!cfg || cfg.enabled === false) return null;
    if (!cfg.hooks || typeof cfg.hooks !== 'object') return { error: 'hooks.json 缺少 hooks 对象', hooks: {} };
    return cfg;
  } catch (e) {
    return { error: 'hooks.json 解析失败：' + e.message, hooks: {} };
  }
}

function matcherOk(matcher, tool) {
  if (!matcher || matcher === '*') return true;
  if (tool == null || tool === '') return false;
  try { return new RegExp('^(?:' + String(matcher) + ')$', 'i').test(String(tool)); } catch (_) { return String(matcher) === String(tool); }
}

function runCommand(hook, payload, workspace, timeoutSec) {
  return new Promise(resolve => {
    let out = '';
    let err = '';
    let done = false;
    const child = spawn(String(hook.command), {
      cwd: workspace,
      shell: true,
      windowsHide: true,
      env: Object.assign({}, process.env, {
        AI_HOOK_EVENT: payload.event,
        AI_HOOK_TOOL: payload.tool || '',
      }),
    });
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { child.kill('SIGKILL'); } catch (_) {}
      resolve({ code: 124, stdout: out, stderr: err + '\n钩子超时' });
    }, Math.max(1, Number(timeoutSec) || 30) * 1000);
    child.stdout.on('data', d => { if (out.length < MAX_CAPTURE) out += d.toString(); });
    child.stderr.on('data', d => { if (err.length < MAX_CAPTURE) err += d.toString(); });
    child.on('error', e => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code: -1, stdout: out, stderr: String(e && e.message || e) });
    });
    child.on('close', code => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code: code == null ? -1 : code, stdout: out, stderr: err });
    });
    child.stdin.on('error', () => {});
    try { child.stdin.end(JSON.stringify(payload)); } catch (_) {}
  });
}

function parseJsonOutput(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch (_) {}
  const i = s.lastIndexOf('{');
  const j = s.lastIndexOf('}');
  if (i >= 0 && j > i) {
    try { return JSON.parse(s.slice(i, j + 1)); } catch (_) {}
  }
  return null;
}

function reasonOf(json, stderr) {
  return String((json && (json.reason || json.stopReason || json.permissionDecisionReason)) || stderr || '').trim();
}

function decide(event, result) {
  const json = parseJsonOutput(result.stdout) || {};
  const decision = String(json.decision || json.permissionDecision || '').toLowerCase();
  const reason = reasonOf(json, result.stderr);
  if (event === 'PreToolUse') {
    if (decision === 'deny' || decision === 'block' || decision === 'ask') {
      return { blocked: true, reason: reason || '钩子拒绝该工具调用' };
    }
    if (result.code === 2) return { blocked: true, reason: reason || '钩子以退出码 2 阻止该工具调用' };
    // 钩子自身崩溃或超时时按 fail-closed 处理，避免安全策略被静默绕过。
    if (result.code === 124 || result.code === -1) {
      return { blocked: true, reason: reason || '钩子执行失败，按 fail-closed 阻止' };
    }
    return { blocked: false, reason: '' };
  }
  if (event === 'Stop') {
    if (decision === 'deny' || decision === 'block' || result.code === 2) {
      return { blocked: true, reason: reason || 'Stop 钩子拒绝结束，任务仍需继续' };
    }
    return { blocked: false, reason: '' };
  }
  return { blocked: false, reason: '' };
}

function logEvent(record) {
  try {
    const dir = store.dirs().data;
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'hooks.log'), JSON.stringify(record) + '\n', 'utf8');
  } catch (_) {}
}

async function runEvent(event, payload, ctx) {
  const workspace = path.resolve((ctx && ctx.workspace) || store.workspace() || '.');
  const cfg = load(workspace);
  if (!cfg) return { ok: true, blocked: false, results: [] };
  if (cfg.error) {
    const blocked = event === 'PreToolUse' || event === 'Stop';
    return { ok: !blocked, blocked, reason: cfg.error, results: [] };
  }
  const list = Array.isArray(cfg.hooks[event]) ? cfg.hooks[event] : [];
  const results = [];
  for (const hook of list) {
    if (!hook || typeof hook.command !== 'string' || !hook.command.trim()) continue;
    if (!matcherOk(hook.matcher, payload.tool)) continue;
    const started = Date.now();
    const r = await runCommand(hook, payload, workspace, hook.timeout_sec);
    const dec = decide(event, r);
    const record = {
      at: new Date().toISOString(),
      event,
      tool: payload.tool || '',
      matcher: hook.matcher || '*',
      command: String(hook.command).slice(0, 300),
      code: r.code,
      ms: Date.now() - started,
      blocked: !!dec.blocked,
      reason: dec.reason ? String(dec.reason).slice(0, 500) : '',
    };
    results.push(record);
    logEvent(record);
    if (dec.blocked) return { ok: false, blocked: true, reason: dec.reason, results };
  }
  return { ok: true, blocked: false, results };
}

async function beforeTool(tool, args, ctx) {
  return runEvent('PreToolUse', {
    event: 'PreToolUse',
    tool: String(tool || ''),
    input: args || {},
    workspace: path.resolve((ctx && ctx.workspace) || store.workspace() || '.'),
    at: new Date().toISOString(),
  }, ctx);
}

async function afterTool(tool, args, result, ctx) {
  return runEvent('PostToolUse', {
    event: 'PostToolUse',
    tool: String(tool || ''),
    input: args || {},
    result: result || null,
    workspace: path.resolve((ctx && ctx.workspace) || store.workspace() || '.'),
    at: new Date().toISOString(),
  }, ctx);
}

async function stop(payload, ctx) {
  return runEvent('Stop', Object.assign({
    event: 'Stop',
    workspace: path.resolve((ctx && ctx.workspace) || store.workspace() || '.'),
    at: new Date().toISOString(),
  }, payload || {}), ctx);
}

module.exports = { EVENTS, configPath, load, beforeTool, afterTool, stop, runEvent };
