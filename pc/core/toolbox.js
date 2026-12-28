'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const hooks = require('./hooks');
const checkpoints = require('./checkpoints');

const BUILTIN_DIR = path.join(__dirname, '..', 'tools');
let cache = null;
let external = [];

function userDir() {
  return path.join(store.dirs().data, 'tools');
}

function safeName(n) { return typeof n === 'string' && /^[a-zA-Z0-9_-]+\.js$/.test(n); }

function loadDir(dir, out, seen) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of ents) {
    if (!e.isFile() || !e.name.toLowerCase().endsWith('.js')) continue;
    const p = path.join(dir, e.name);
    const real = (() => { try { return fs.realpathSync(p); } catch (_) { return p; } })();
    if (seen.has(real)) continue;
    seen.add(real);
    try {
      delete require.cache[require.resolve(p)];
      const mod = require(p);
      const list = Array.isArray(mod) ? mod : (Array.isArray(mod.tools) ? mod.tools : [mod]);
      for (const t of list) {
        if (!t || typeof t.name !== 'string' || typeof t.run !== 'function') continue;
        if (out.some(x => x.name === t.name)) continue;
        out.push({
          name: t.name,
          description: String(t.description || ''),
          parameters: t.parameters || { type: 'object', properties: {} },
          run: t.run,
          source: p,
        });
      }
    } catch (e) {
      console.error('[toolbox] 加载失败', p, e.message);
    }
  }
}

function reload() {
  const tools = [];
  const seen = new Set();
  loadDir(BUILTIN_DIR, tools, seen);
  loadDir(userDir(), tools, seen);
  external = [];
  cache = tools;
  return tools;
}

// 外部工具（如 MCP）由 main 在启动/设置保存时发现后注入；不写文件、不重启即可出现在工具 schema。
function registerExternal(list) {
  if (!Array.isArray(list) || !list.length) return all();
  const base = cache || reload();
  external = list.filter(t => t && typeof t.name === 'string' && typeof t.run === 'function')
    .map(t => ({ name: t.name, description: String(t.description || ''), parameters: t.parameters || { type: 'object', properties: {} }, run: t.run, source: t.source || 'mcp' }));
  for (const t of external) {
    if (base.some(x => x.name === t.name)) continue;
    base.push(t);
  }
  return base;
}

function clearExternal() {
  if (!cache) return;
  if (!external.length) return;
  const names = new Set(external.map(t => t.name));
  cache = cache.filter(t => !names.has(t.name));
  external = [];
}

function all() {
  return cache || reload();
}

function schemas() {
  return all().map(t => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

// 外部工具（MCP 等）单独给一份 schema：它们由用户显式配置，必须始终对模型可见，
// 不能和内置扩展工具一起被 toolSchemaLimit 截掉，否则模型只能"口头假装调用"。
function externalSchemas() {
  return external.map(t => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

function prompt(settings, names) {
  const cap = Number(settings && settings.toolPromptChars);
  const only = names instanceof Set ? names : null;
  return all().filter(t => !only || only.has(t.name)).map(t => {
    const d = String(t.description || '').replace(/\s+/g, ' ').trim();
    const text = cap > 0 ? d.slice(0, cap) : d;
    return `- ${t.name}: ${text}`;
  }).join('\n');
}

async function run(name, args, ctx) {
  const t = all().find(x => x.name === name);
  if (!t) return null;
  const c = ctx || {};
  let pre;
  try {
    pre = await hooks.beforeTool(name, args || {}, c);
  } catch (e) {
    return { ok: false, output: '钩子检查失败，已按 fail-closed 阻止：' + e.message, hookBlocked: true };
  }
  if (pre && pre.blocked) return { ok: false, output: '已被钩子阻止：' + pre.reason, hookBlocked: true };
  // 一次工具调用＝一个检查点：真正写盘的文件在事务里留底，结束后合成可回滚的快照。
  let tx = null;
  if (c.workspace) { try { tx = checkpoints.begin({ workspace: c.workspace, tool: name }); } catch (_) {} }
  let result;
  let error = null;
  try {
    result = await t.run(args || {}, c);
  } catch (e) {
    error = e;
    result = { ok: false, output: '工具异常：' + (e && e.message || e) };
  }
  if (tx) {
    try {
      const m = checkpoints.commit();
      if (m) { checkpoints.prune(c.workspace, Number(c.checkpointKeep) || Number(c.settings && c.settings.checkpointKeep) || 50); if (typeof c.onCheckpoint === 'function') c.onCheckpoint(m); }
    } catch (_) {}
  }
  try { await hooks.afterTool(name, args || {}, result, c); } catch (_) {}
  if (error) throw error;
  return result;
}

async function downloadTo(url, dest, sha256, maxBytes, timeoutSec) {
  const signal = Number(timeoutSec) > 0 ? AbortSignal.timeout(Number(timeoutSec) * 1000) : undefined;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (maxBytes > 0 && buf.length > maxBytes) throw new Error('文件超过大小上限');
  if (sha256) {
    const got = crypto.createHash('sha256').update(buf).digest('hex');
    if (got.toLowerCase() !== String(sha256).toLowerCase()) throw new Error('sha256 不匹配：' + dest);
  }
  fs.writeFileSync(dest, buf);
}

// 首次启动/设置变更时按清单补齐可选工具；清单为空则完全跳过，不联网。
async function ensureOptional(settings, force) {
  const url = String((settings && settings.toolPackUrl) || '').trim();
  if (!/^https:\/\//i.test(url)) return { ok: true, skipped: true };
  const dir = userDir();
  fs.mkdirSync(dir, { recursive: true });
  const tag = crypto.createHash('sha1').update(url).digest('hex').slice(0, 12);
  const marker = path.join(dir, '.pack-' + tag + '.json');
  if (fs.existsSync(marker) && !force) return { ok: true, cached: true };
  try {
    if (force) { try { fs.unlinkSync(marker); } catch (_) {} }
    const res = await fetch(url, { signal: AbortSignal.timeout(Math.max(1, Number(settings && settings.toolPackTimeoutSec) || 30) * 1000) });
    if (!res.ok) throw new Error('清单 HTTP ' + res.status);
    const manifest = await res.json();
    const maxFiles = Math.max(1, Number(settings && settings.toolPackMaxFiles) || 30);
    const maxMb = Math.max(1, Number(settings && settings.toolPackMaxMb) || 2);
    const list = Array.isArray(manifest.tools) ? manifest.tools.slice(0, maxFiles) : [];
    let n = 0;
    for (const it of list) {
      if (!safeName(it.file) || !/^https:\/\//i.test(String(it.url || ''))) continue;
      await downloadTo(it.url, path.join(dir, it.file), it.sha256, maxMb * 1024 * 1024, Number(settings.toolPackTimeoutSec) || 30);
      n++;
    }
    fs.writeFileSync(marker, JSON.stringify({ url, count: n, at: new Date().toISOString() }));
    reload();
    return { ok: true, count: n };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = { reload, all, schemas, externalSchemas, prompt, run, ensureOptional, registerExternal, clearExternal, userDir, BUILTIN_DIR };
