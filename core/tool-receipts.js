'use strict';

// 工具收据：一次用户请求＝一个 runId，这次请求里每个工具调用的耗时、成败、输出规模都落到一张收据上。
// 目的不是统计好看，而是长任务出问题时能按“某一次请求”完整回放：哪个工具、跑了多久、退出成没成、输出多大。
// 收据按天分文件、按 runId 聚合，单条只记摘要和参数指纹，不存用户文件内容。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let root = '';

function configure(dir) {
  root = String(dir || '');
}

function workRoot() {
  return root || path.join(require('os').tmpdir(), 'aicoder-receipts');
}

function dayKey(d) {
  const t = d instanceof Date ? d : new Date();
  return t.toISOString().slice(0, 10);
}

function fileFor(runId) {
  const id = String(runId || '');
  const m = /^r(\d{4})(\d{2})(\d{2})/.exec(id);
  const day = m ? (m[1] + '-' + m[2] + '-' + m[3]) : dayKey(new Date());
  return path.join(workRoot(), day + '.jsonl');
}

function newRunId() {
  const d = new Date();
  const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')
    + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + String(d.getSeconds()).padStart(2, '0');
  return 'r' + stamp + '-' + crypto.randomBytes(3).toString('hex');
}

function digest(args) {
  let text = '';
  try { text = JSON.stringify(args || {}); } catch (_) { text = String(args); }
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 12) + ':' + text.length;
}

function append(line) {
  const file = fileFor(line.runId);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(line) + '\n');
  } catch (_) {}
}

// 请求开始：记一条 head，方便按 run 过滤和统计
function begin(runId, meta) {
  if (!runId) return;
  const m = meta || {};
  append({
    runId: String(runId || ''),
    at: new Date().toISOString(),
    kind: 'run',
    workspace: String(m.workspace || ''),
    mode: String(m.mode || ''),
    model: String(m.model || ''),
    text: String(m.text || '').slice(0, 160),
  });
}

// 一次工具调用结束：成败、耗时、退出码、输出规模、参数指纹
// exit 只在真的跑了外部命令时有值（0 成功、非 0 失败、-1 启动失败）；纯内部工具留空，不写 0 冒充成功。
function record(runId, entry) {
  if (!runId) return;
  const e = entry || {};
  const line = {
    runId: String(runId || ''),
    at: new Date().toISOString(),
    kind: 'tool',
    tool: String(e.tool || ''),
    ok: e.ok !== false,
    ms: Math.max(0, Math.round(Number(e.ms) || 0)),
    args: digest(e.args),
    outputChars: String(e.output == null ? '' : e.output).length,
    error: e.error ? String(e.error).slice(0, 300) : '',
  };
  if (e.exit !== null && e.exit !== undefined && e.exit !== '' && Number.isFinite(Number(e.exit))) {
    line.exit = Math.round(Number(e.exit));
  }
  append(line);
}

// 请求收尾：记一条 end，带总数、失败数、总耗时
function end(runId, extra) {
  if (!runId) return;
  const e = extra || {};
  append({
    runId: String(runId || ''),
    at: new Date().toISOString(),
    kind: 'end',
    tools: Number(e.tools) || 0,
    fails: Number(e.fails) || 0,
    ms: Math.max(0, Math.round(Number(e.ms) || 0)),
  });
}

function readFileLines(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch (_) {}
  }
  return out;
}

function read(runId) {
  const items = readFileLines(fileFor(runId)).filter(x => x.runId === String(runId));
  const head = items.find(x => x.kind === 'run') || null;
  const tail = items.find(x => x.kind === 'end') || null;
  const tools = items.filter(x => x.kind === 'tool');
  // 工具合计只说明工具本身花了多少；请求整体还说模型思考和排队的时间，两者必须分开看
  const toolsMs = tools.reduce((a, b) => a + (Number(b.ms) || 0), 0);
  const fails = tools.filter(x => x.ok === false).length;
  const slowest = tools.slice().sort((a, b) => (b.ms || 0) - (a.ms || 0))[0] || null;
  // 整体耗时以收尾记录为准；还没收尾（生成中）就按到现在为止算
  let wallMs = 0;
  if (tail) wallMs = Number(tail.ms) || 0;
  else if (head && head.at) wallMs = Math.max(0, Date.now() - Date.parse(head.at));
  return { runId: String(runId), head, tail, tools, toolsMs, totalMs: toolsMs, wallMs, fails, slowest };
}

// 最近 N 个请求的摘要（按 runId 去重，最新在前）
function recent(limit) {
  const max = Math.max(1, Number(limit) || 10);
  let files = [];
  try {
    files = fs.readdirSync(workRoot()).filter(f => f.endsWith('.jsonl')).sort().reverse();
  } catch (_) { return []; }
  const seen = new Set();
  const out = [];
  for (const f of files) {
    const items = readFileLines(path.join(workRoot(), f));
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.kind !== 'run' || !it.runId || seen.has(it.runId)) continue;
      seen.add(it.runId);
      const r = read(it.runId);
      out.push({
        runId: r.runId,
        at: (r.head && r.head.at) || it.at,
        workspace: (r.head && r.head.workspace) || '',
        mode: (r.head && r.head.mode) || '',
        model: (r.head && r.head.model) || '',
        text: (r.head && r.head.text) || '',
        tools: r.tools.length,
        fails: r.fails,
        wallMs: r.wallMs,
        toolsMs: r.toolsMs,
        totalMs: r.toolsMs,
        slowest: r.slowest ? { tool: r.slowest.tool, ms: r.slowest.ms } : null,
      });
      if (out.length >= max) return out;
    }
  }
  return out;
}

// 清理：只保留最近 N 天（按文件名日期与今天比较），避免长期累积。
function prune(days) {
  const keep = Math.max(1, Number(days) || 14);
  const today = new Date();
  const limit = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (keep - 1)).getTime();
  let files = [];
  try { files = fs.readdirSync(workRoot()).filter(f => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)); } catch (_) { return 0; }
  let n = 0;
  for (const f of files) {
    const t = Date.parse(f.slice(0, 10) + 'T00:00:00');
    if (!Number.isFinite(t) || t >= limit) continue;
    try { fs.unlinkSync(path.join(workRoot(), f)); n++; } catch (_) {}
  }
  return n;
}

module.exports = { configure, newRunId, begin, record, end, read, recent, prune, fileFor, digest };
