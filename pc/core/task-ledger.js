'use strict';

// 长任务台账：把目标、计划、验收、检查点和证据写成可恢复的本地事件账本。
// 设计参考 durable execution 的 checkpoint + event history：
// 1) 每个写操作先写事件、再原子落状态；2) 事件带 prev/hash 哈希链，篡改可检测；
// 3) 验收只认真实命令结果，不把模型自述当成通过；4) 关闭前必须逐项验收。

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const store = require('./store');
const paths = require('./paths');

const VERSION = 1;
const LOCK_STALE_MS = 10 * 60 * 1000;

function nowIso() { return new Date().toISOString(); }
function sha256(text) { return crypto.createHash('sha256').update(String(text)).digest('hex'); }
function safeId(id) { return typeof id === 'string' && /^t[0-9a-z]{6,40}$/i.test(id); }
function oneLine(s, max) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 240); }
function readJson(file, fallback) {
  try { const s = fs.readFileSync(file, 'utf8'); return s.trim() ? JSON.parse(s) : fallback; } catch (_) { return fallback; }
}
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + crypto.randomBytes(3).toString('hex');
  fs.writeFileSync(tmp, text, 'utf8');
  try {
    if (fs.existsSync(file)) {
      try { fs.copyFileSync(file, file + '.bak'); } catch (_) {}
    }
    try { fs.renameSync(tmp, file); }
    catch (_) { try { fs.unlinkSync(file); } catch (_) {}; fs.renameSync(tmp, file); }
  } finally {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
  }
}
function writeJson(file, obj) { writeAtomic(file, JSON.stringify(obj, null, 2) + '\n'); }

function dataRoot(settings) {
  const custom = settings && String(settings.taskLedgerDir || '').trim();
  if (custom) return path.resolve(paths.expand(custom));
  const data = (store.dirs() && store.dirs().data) || path.join(os.homedir(), '.aicoder');
  return path.join(data, 'tasks');
}
function workspaceKey(workspace) {
  return sha256(path.resolve(workspace || '.')).slice(0, 16);
}
function taskDir(root, id) {
  if (!safeId(id)) return '';
  return path.join(root, id);
}

function indexFile(root) { return path.join(root, 'index.json'); }
function eventsFile(dir) { return path.join(dir, 'events.jsonl'); }
function stateFile(dir) { return path.join(dir, 'state.json'); }

function getIndex(settings) {
  const root = dataRoot(settings);
  const j = readJson(indexFile(root), { version: VERSION, workspaces: {} });
  return { root, data: (j && j.workspaces && typeof j.workspaces === 'object') ? j : { version: VERSION, workspaces: {} } };
}
function saveIndex(root, index) { writeJson(indexFile(root), index); }

function setActive(settings, workspace, id) {
  const { root, data } = getIndex(settings);
  const key = workspaceKey(workspace);
  data.workspaces[key] = { path: path.resolve(workspace || '.'), activeId: id, updatedAt: nowIso() };
  saveIndex(root, data);
}
function activeId(settings, workspace) {
  const { data } = getIndex(settings);
  const it = data.workspaces[workspaceKey(workspace)];
  return it && safeId(it.activeId) ? it.activeId : '';
}

function acquireLock(dir) {
  const lock = path.join(dir, '.lock');
  for (let i = 0; i < 3; i++) {
    try {
      const fd = fs.openSync(lock, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: nowIso() }));
      fs.closeSync(fd);
      return () => { try { fs.unlinkSync(lock); } catch (_) {} };
    } catch (e) {
      let st = null;
      try { st = fs.statSync(lock); } catch (_) {}
      if (!st) continue;
      const age = Date.now() - st.mtimeMs;
      let alive = true;
      try { const meta = JSON.parse(fs.readFileSync(lock, 'utf8')); if (meta && meta.pid) process.kill(Number(meta.pid), 0); } catch (_) { alive = false; }
      if (age > LOCK_STALE_MS || !alive) { try { fs.unlinkSync(lock); } catch (_) {}; continue; }
      throw new Error('台账正被另一个进程写入，请稍后重试');
    }
  }
  throw new Error('无法获取台账写锁');
}

function eventHash(ev) {
  return sha256(stable({ seq: ev.seq, at: ev.at, type: ev.type, data: ev.data, prev: ev.prev }));
}

function readEvents(dir) {
  const file = eventsFile(dir);
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch (_) { return { ok: true, events: [], last: null, error: '' }; }
  const events = [];
  let prev = '';
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let ev;
    try { ev = JSON.parse(line); } catch (_) { return { ok: false, events, last: prev, error: '事件 JSON 损坏：第 ' + (events.length + 1) + ' 行' }; }
    if (Number(ev.seq) !== events.length + 1) return { ok: false, events, last: prev, error: '事件序号断裂：期望 ' + (events.length + 1) + '，实际 ' + ev.seq };
    if (String(ev.prev || '') !== prev) return { ok: false, events, last: prev, error: '事件前向哈希断裂：第 ' + ev.seq + ' 条' };
    const h = eventHash(ev);
    if (String(ev.hash || '') !== h) return { ok: false, events, last: prev, error: '事件哈希校验失败：第 ' + ev.seq + ' 条' };
    prev = h;
    events.push(ev);
  }
  return { ok: true, events, last: prev, error: '' };
}

function integrity(state, eventsInfo) {
  const eb = eventsInfo || {};
  if (!eb.ok) return { ok: false, error: eb.error || '事件链损坏', events: (eb.events || []).length };
  const last = eb.last || '';
  const stateHash = String(state && state.lastHash || '');
  if (stateHash !== last) return { ok: false, error: '状态快照与事件链不一致（state=' + stateHash.slice(0, 12) + '，events=' + last.slice(0, 12) + '）', events: (eb.events || []).length };
  if (Number(state && state.lastSeq || 0) !== (eb.events || []).length) return { ok: false, error: '状态事件序号与事件链不一致', events: (eb.events || []).length };
  return { ok: true, error: '', events: (eb.events || []).length, lastHash: last };
}

function loadTask(id, settings) {
  if (!safeId(id)) return { ok: false, error: 'task_id 不合法' };
  const dir = taskDir(dataRoot(settings), id);
  if (!dir || !fs.existsSync(dir)) return { ok: false, error: '任务不存在：' + id };
  let state = readJson(stateFile(dir), null);
  const ev = readEvents(dir);
  if (!state) {
    if (!ev.ok || !ev.events.length) return { ok: false, error: '任务状态文件缺失：' + id };
    const rebuilt = rebuildFromEvents(id, ev.events);
    if (!rebuilt) return { ok: false, error: '任务状态文件缺失，且无法从事件重放：' + id };
    rebuilt.recovered = true;
    writeJson(stateFile(dir), rebuilt);
    state = rebuilt;
  }
  const first = integrity(state, ev);
  if (!first.ok && ev.ok && ev.events.length) {
    // 事件链完整、快照落后：这是“事件已写、状态还没落盘”的崩溃窗口，按事件重放恢复。
    const rebuilt = rebuildFromEvents(id, ev.events);
    if (rebuilt) {
      rebuilt.recovered = true;
      writeJson(stateFile(dir), rebuilt);
      state = rebuilt;
    }
  }
  const chk = integrity(state, ev);
  return { ok: chk.ok, error: chk.error, state, dir, integrity: chk, events: ev.events, recovered: !!(state && state.recovered) };
}

function rebuildFromEvents(id, events) {
  const start = events[0] && events[0].type === 'start' ? events[0].data : null;
  if (!start) return null;
  const state = {
    version: VERSION, id, title: start.title || '未命名长任务', goal: start.goal || '',
    workspace: start.workspace || '.', status: 'running',
    plan: Array.isArray(start.plan) ? start.plan : [],
    acceptance: Array.isArray(start.acceptance) ? start.acceptance : [],
    risks: Array.isArray(start.risks) ? start.risks : [],
    next: start.next || '', checkpoints: [],
    verified_state: { at: '', command: '', code: null, outputHash: '', acceptance: [], ok: false },
    createdAt: events[0].at, updatedAt: events[0].at,
    lastSeq: 0, lastHash: '', closedAt: '', recovered: false,
  };
  for (const ev of events) {
    state.updatedAt = ev.at;
    if (ev.type === 'checkpoint' && ev.data && ev.data.checkpoint) {
      state.checkpoints.push(ev.data.checkpoint);
      const pid = ev.data.plan_id;
      if (pid) {
        const p = state.plan.find(x => x.id === pid);
        if (p) p.status = ev.data.checkpoint.status === 'failed' ? 'failed' : ev.data.checkpoint.status === 'blocked' ? 'pending' : 'done';
      }
      if (ev.data.checkpoint.status === 'failed' || ev.data.checkpoint.status === 'blocked') state.status = 'blocked';
      if (ev.data.next != null) state.next = String(ev.data.next || '');
    } else if (ev.type === 'verify' && ev.data && ev.data.result) {
      const r = ev.data.result;
      for (const aid of (ev.data.acceptance_ids || [])) {
        const a = state.acceptance.find(x => x.id === aid);
        if (!a) continue;
        a.status = r.ok ? 'verified' : 'failed';
        a.verifiedBy = r.ok ? (r.command ? 'command' : 'workspace') : '';
        a.evidence = a.evidence || [];
        a.evidence.push({ at: r.at, command: r.command, code: r.code, outputHash: r.outputHash });
      }
      state.checkpoints.push({
        id: 'C' + (state.checkpoints.length + 1), at: r.at,
        step: '真实验收：' + (ev.data.acceptance_ids || []).join(','), status: r.ok ? 'done' : 'failed',
        note: r.ok ? (r.command ? '命令退出码 0' : '工作区文件变化已核实') : '验收未通过', evidence: [String(r.outputTail || '')].filter(Boolean), files: [],
      });
      state.verified_state = {
        at: r.at, command: String(r.command || ''), code: r.code,
        outputHash: String(r.outputHash || ''), ok: !!r.ok,
        acceptance: (ev.data.acceptance_ids || []).map(id => {
          const a = state.acceptance.find(x => x.id === id);
          return { id, status: a ? a.status : 'unknown' };
        }),
      };
      if (!r.ok) state.status = 'blocked';
    } else if (ev.type === 'close') {
      state.status = 'done';
      state.closedAt = ev.at;
      const planStates = ev.data && Array.isArray(ev.data.plan) ? ev.data.plan : [];
      for (const p of planStates) {
        const item = state.plan.find(x => x.id === p.id);
        if (item) item.status = p.status === 'failed' ? 'failed' : 'done';
      }
      if (ev.data && ev.data.next != null) state.next = String(ev.data.next || '');
    }
    state.lastSeq = Number(ev.seq || 0);
    state.lastHash = String(ev.hash || '');
  }
  return state;
}

function appendEvent(dir, state, type, data) {
  const seq = Number(state.lastSeq || 0) + 1;
  const ev = { seq, at: nowIso(), type: String(type || 'event'), data: data || {}, prev: String(state.lastHash || '') };
  ev.hash = eventHash(ev);
  fs.appendFileSync(eventsFile(dir), JSON.stringify(ev) + '\n', 'utf8');
  state.lastSeq = seq;
  state.lastHash = ev.hash;
  state.updatedAt = ev.at;
  writeJson(stateFile(dir), state);
  return ev;
}

function normPlan(plan) {
  return (Array.isArray(plan) ? plan : []).map((x, i) => {
    if (typeof x === 'string') return { id: 'P' + (i + 1), text: oneLine(x, 300), status: 'pending' };
    const o = x || {};
    return { id: String(o.id || ('P' + (i + 1))), text: oneLine(o.text || o.step || o.title, 300), status: String(o.status || 'pending') };
  }).filter(x => x.text);
}
function normAcceptance(list) {
  return (Array.isArray(list) ? list : []).map((x, i) => {
    if (typeof x === 'string') return { id: 'A' + (i + 1), text: oneLine(x, 300), command: oneLine(inferCommand(x), 200), status: 'pending', verifiedBy: '', evidence: [] };
    const o = x || {};
    return { id: String(o.id || ('A' + (i + 1))), text: oneLine(o.text || o.title, 300), command: oneLine(o.command || inferCommand(o.text || o.title), 200), status: String(o.status || 'pending'), verifiedBy: '', evidence: [] };
  }).filter(x => x.text);
}

function inferCommand(text) {
  const s = String(text || '').replace(/`/g, ' ').trim();
  // 只从验收文字里提取明确命令，避免把“退出码 0/且 dist…”这类中文尾巴带进命令行。
  let m = s.match(/npm\s+(run\s+)?(test|build|lint|typecheck|start|install)\b/i);
  if (m) return 'npm ' + (m[1] ? 'run ' : '') + m[2].toLowerCase();
  m = s.match(/node\s+-e\s+("[^"]*"|'[^']*')/i);
  if (m) return 'node -e ' + m[1];
  m = s.match(/(python\s+-m\s+pytest|pytest|go\s+test|cargo\s+(?:test|build)|dotnet\s+test|mvn\s+test|gradle\s+test|cmake\s+--build)\b/i);
  if (m) return m[1];
  return '';
}

function cmdKey(command) {
  return String(command || '')
    .toLowerCase()
    .replace(/[`"']/g, '')
    .replace(/\s+/g, ' ')
    .replace(/npm run /g, 'npm ')
    .replace(/pnpm run /g, 'pnpm ')
    .replace(/yarn run /g, 'yarn ')
    .replace(/bun run /g, 'bun ')
    .trim();
}

function commandMatches(acceptance, actual) {
  const want = cmdKey(acceptance && acceptance.command);
  const got = cmdKey(actual);
  if (!want) return true;
  if (!got) return false;
  if (got === want) return true;
  // node -e / python -c 这类命令后面常跟长脚本，只比较前两个词。
  const wantHead = want.split(' ').slice(0, 2).join(' ');
  const gotHead = got.split(' ').slice(0, 2).join(' ');
  if (wantHead === gotHead && /^(-e|-c)$/.test(want.split(' ')[1] || '')) return true;
  return got.startsWith(want + ' ') || want.startsWith(got + ' ');
}
function normStrings(v, max, cap) {
  return (Array.isArray(v) ? v : []).map(x => typeof x === 'string' ? x : JSON.stringify(x)).map(x => String(x || '').trim()).filter(Boolean).slice(0, max || 50).map(x => x.slice(0, cap || 1000));
}

function create(input, settings, workspace) {
  const root = dataRoot(settings);
  fs.mkdirSync(root, { recursive: true });
  const title = oneLine(input && (input.title || input.goal), 80) || '未命名长任务';
  const goal = String((input && input.goal) || '').trim() || title;
  const plan = normPlan(input && input.plan);
  const acceptance = normAcceptance(input && input.acceptance);
  if (!acceptance.length) return { ok: false, error: '长任务至少需要一条 acceptance 验收项；否则无法判断是否真正完成' };
  const id = 't' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  const state = {
    version: VERSION, id, title, goal,
    workspace: path.resolve(workspace || '.'),
    status: 'running', plan, acceptance,
    risks: normStrings(input && input.risks, 20, 300),
    next: oneLine(input && input.next, 300),
    checkpoints: [], createdAt: nowIso(), updatedAt: nowIso(),
    verified_state: { at: '', command: '', code: null, outputHash: '', acceptance: [], ok: false },
    lastSeq: 0, lastHash: '', closedAt: '',
  };
  appendEvent(dir, state, 'start', { title, goal, plan, acceptance, risks: state.risks, next: state.next, workspace: state.workspace });
  setActive(settings, workspace, id);
  return { ok: true, id, state, output: '已建立长任务台账 ' + id + '：' + title + '\n验收项 ' + acceptance.map(a => a.id + '=' + a.text).join('；') };
}

function status(id, settings, workspace) {
  const tid = id || activeId(settings, workspace);
  if (!tid) return { ok: false, error: '当前工作区没有活动长任务' };
  const t = loadTask(tid, settings);
  if (!t.ok) return { ok: false, error: t.error, task_id: tid, integrity: t.integrity };
  return { ok: true, task_id: tid, state: t.state, integrity: t.integrity, dir: t.dir };
}

function checkpoint(id, input, settings, workspace) {
  const tid = id || activeId(settings, workspace);
  if (!tid) return { ok: false, error: '当前工作区没有活动长任务' };
  const t = loadTask(tid, settings);
  if (!t.ok) return { ok: false, error: t.error, integrity: t.integrity };
  const dir = t.dir;
  const unlock = acquireLock(dir);
  try {
    const cur = loadTask(tid, settings);
    if (!cur.ok) return { ok: false, error: cur.error, integrity: cur.integrity };
    const state = cur.state;
    if (state.status === 'done') return { ok: false, error: '任务已关闭，不能再写检查点' };
    const planId = String((input && input.plan_id) || '');
    const step = oneLine(input && input.step, 300);
    const st = String((input && input.status) || 'done');
    if (planId) {
      const p = state.plan.find(x => x.id === planId);
      if (!p) return { ok: false, error: '计划项不存在：' + planId };
      p.status = st === 'failed' ? 'failed' : st === 'pending' ? 'pending' : st === 'skipped' ? 'skipped' : st === 'blocked' ? 'pending' : 'done';
    }
    const files = [];
    for (const rel of normStrings(input && input.files, 50, 500)) {
      const abs = path.resolve(state.workspace, rel);
      if (abs !== path.resolve(state.workspace) && !abs.startsWith(path.resolve(state.workspace) + path.sep)) {
        files.push({ path: rel, exists: false, error: '路径不在工作区' });
        continue;
      }
      if (!fs.existsSync(abs)) { files.push({ path: rel, exists: false, error: '文件不存在' }); continue; }
      const stat = fs.statSync(abs);
      files.push({ path: rel, exists: true, size: stat.size, sha256: fs.statSync(abs).isFile() ? sha256(fs.readFileSync(abs)) : '' });
    }
    const evidence = normStrings(input && input.evidence, 50, 2000);
    const cp = {
      id: 'C' + (state.checkpoints.length + 1), at: nowIso(),
      step: step || (planId ? '计划项 ' + planId : '检查点'),
      status: st === 'failed' ? 'failed' : st === 'blocked' ? 'blocked' : 'done',
      note: oneLine(input && input.note, 500), evidence, files,
    };
    state.checkpoints.push(cp);
    if (cp.status === 'blocked' || cp.status === 'failed') state.status = 'blocked';
    else if (state.status === 'blocked') state.status = 'running';
    if (input && input.next != null) state.next = oneLine(input.next, 300);
    appendEvent(dir, state, 'checkpoint', { checkpoint: cp, plan_id: planId, next: state.next });
    return { ok: cp.status !== 'failed', task_id: tid, checkpoint: cp, state, output: '已记录检查点 ' + cp.id + '：' + cp.step + '（' + cp.status + '）' };
  } finally { unlock(); }
}

function recordVerify(id, input, result, settings, workspace) {
  const tid = id || activeId(settings, workspace);
  if (!tid) return { ok: false, error: '当前工作区没有活动长任务' };
  const t = loadTask(tid, settings);
  if (!t.ok) return { ok: false, error: t.error, integrity: t.integrity };
  const dir = t.dir;
  const unlock = acquireLock(dir);
  try {
    const cur = loadTask(tid, settings);
    if (!cur.ok) return { ok: false, error: cur.error, integrity: cur.integrity };
    const state = cur.state;
    if (state.status === 'done') return { ok: false, error: '任务已关闭' };
    let ids = Array.isArray(input && input.acceptance_ids) ? input.acceptance_ids.map(String) : [];
    if (!ids.length && input && input.acceptance_id) ids = [String(input.acceptance_id)];
    if (!ids.length) ids = state.acceptance.filter(a => a.status !== 'verified').slice(0, 1).map(a => a.id);
    // 编号大小写不敏感：模型常把 A1 写成 a1，不能因此判成"没有这一项"。
    const normId = (v) => String(v == null ? '' : v).trim().toUpperCase();
    const wantIds = ids.map(normId);
    const targets = state.acceptance.filter(a => wantIds.includes(normId(a.id)));
    if (!targets.length) return { ok: false, error: '没有匹配的验收项：' + (ids.join(',') || '(空)') };
    const mismatch = targets.find(a => a.command && !commandMatches(a, result && result.command));
    if (mismatch) {
      return {
        ok: false, task_id: tid, state,
        error: '验收 ' + mismatch.id + ' 绑定命令“' + mismatch.command + '”，实际执行的是“' + String(result && result.command || '') + '”；不能用别的命令冒充验收。',
      };
    }
    const entry = {
      at: nowIso(), command: String(result && result.command || ''),
      ok: !!(result && result.ok), code: Number(result && result.code != null ? result.code : (result && result.ok ? 0 : 1)),
      ms: Number(result && result.ms || 0),
      outputTail: String(result && result.output || '').slice(-2500),
      outputHash: sha256(String(result && result.output || '')),
      task: String(input && input.task || 'custom'),
    };
    for (const a of targets) {
      a.status = entry.ok ? 'verified' : 'failed';
      a.verifiedBy = entry.ok ? (entry.command ? 'command' : 'workspace') : '';
      // 验收时实际执行的命令要回填到验收项，避免出现“by=command 但 command 为空”。
      if (entry.command) a.command = entry.command;
      a.evidence = a.evidence || [];
      a.evidence.push({ at: entry.at, command: entry.command, code: entry.code, outputHash: entry.outputHash });
    }
    const proofLabel = entry.command ? '命令退出码 0' : '工作区文件变化已核实';
    state.checkpoints.push({
      id: 'C' + (state.checkpoints.length + 1), at: entry.at,
      step: '真实验收：' + targets.map(a => a.id).join(','), status: entry.ok ? 'done' : 'failed',
      note: entry.ok ? proofLabel : '验收未通过', evidence: [entry.outputTail].filter(Boolean), files: [],
    });
    state.verified_state = {
      at: entry.at, command: entry.command, code: entry.code,
      outputHash: entry.outputHash, ok: !!entry.ok,
      acceptance: targets.map(a => ({ id: a.id, status: a.status })),
    };
    if (!entry.ok) state.status = 'blocked';
    appendEvent(dir, state, 'verify', { acceptance_ids: targets.map(a => a.id), result: entry, next: state.next });
    return {
      ok: entry.ok, task_id: tid, acceptance: targets.map(a => ({ id: a.id, status: a.status })),
      result: entry, state,
      output: (entry.ok ? '验收通过：' : '验收未通过：') + targets.map(a => a.id).join(',') +
        '\n命令：' + entry.command + '\n退出码：' + entry.code + '\n' + entry.outputTail.slice(-1200),
    };
  } finally { unlock(); }
}

function close(id, settings, workspace) {
  const tid = id || activeId(settings, workspace);
  if (!tid) return { ok: false, error: '当前工作区没有活动长任务' };
  const t = loadTask(tid, settings);
  if (!t.ok) return { ok: false, error: t.error, integrity: t.integrity };
  const dir = t.dir;
  const unlock = acquireLock(dir);
  try {
    const cur = loadTask(tid, settings);
    if (!cur.ok) return { ok: false, error: cur.error, integrity: cur.integrity };
    const state = cur.state;
    const pending = state.acceptance.filter(a => a.status !== 'verified');
    if (pending.length) {
      return {
        ok: false, task_id: tid,
        error: '还有验收项没有真实验收，不能关闭：' + pending.map(a => a.id + '=' + a.text + '（' + a.status + '）').join('；'),
        state,
      };
    }
    // 关闭代表任务已完成：已通过真实验收，未失败的计划项应同步收口，避免台账出现“完成但计划仍待办”。
    for (const p of state.plan || []) if (p.status !== 'failed') p.status = 'done';
    state.status = 'done';
    state.next = '';
    state.closedAt = nowIso();
    appendEvent(dir, state, 'close', {
      acceptance: state.acceptance.map(a => ({ id: a.id, status: a.status, verifiedBy: a.verifiedBy })),
      plan: state.plan.map(p => ({ id: p.id, status: p.status })),
      next: '',
    });
    return { ok: true, task_id: tid, state, output: '任务已关闭：' + tid + '；全部 ' + state.acceptance.length + ' 条验收均已由真实命令通过' };
  } finally { unlock(); }
}

function list(settings, workspace, limit) {
  const { root, data } = getIndex(settings);
  const out = [];
  let ents = [];
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch (_) {}
  for (const e of ents) {
    if (!e.isDirectory() || !safeId(e.name)) continue;
    const st = readJson(stateFile(path.join(root, e.name)), null);
    if (!st) continue;
    if (workspace && path.resolve(st.workspace || '') !== path.resolve(workspace)) continue;
    out.push({
      id: st.id, title: st.title, status: st.status, workspace: st.workspace,
      createdAt: st.createdAt, updatedAt: st.updatedAt,
      acceptance: (st.acceptance || []).map(a => ({ id: a.id, status: a.status })),
      checkpoints: (st.checkpoints || []).length,
      active: data.workspaces[workspaceKey(workspace)] && data.workspaces[workspaceKey(workspace)].activeId === st.id,
    });
  }
  out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return { ok: true, tasks: out.slice(0, Math.max(1, Number(limit) || 20)), total: out.length };
}

function promptBlock(settings, workspace) {
  if (!settings || settings.taskLedgerEnabled === false) return '';
  const tid = activeId(settings, workspace);
  if (!tid) return '';
  const t = loadTask(tid, settings);
  if (!t.ok || !t.state || (t.state.status !== 'running' && t.state.status !== 'blocked') || !t.state.acceptance) return '';
  const cap = Math.max(500, Number(settings.taskLedgerInjectChars) || 6000);
  const s = t.state;
  const plan = (s.plan || []).map(p => `${p.id}:${p.status === 'done' ? '✓' : p.status === 'failed' ? '✗' : '○'} ${p.text}`).join('\n');
  const acc = (s.acceptance || []).map(a => `${a.id}:${a.status === 'verified' ? '✓' : a.status === 'failed' ? '✗' : '○'} ${a.text}`).join('\n');
  const last = (s.checkpoints || []).slice(-3).map(c => `- ${c.at} ${c.step} [${c.status}] ${c.note || ''}`).join('\n');
  const verified = s.verified_state && s.verified_state.at
    ? `最近真实验收：${s.verified_state.ok ? '通过' : '未通过'}｜${s.verified_state.command || '文件级'}｜退出码 ${s.verified_state.code == null ? '无' : s.verified_state.code}｜${s.verified_state.at}`
    : '';
  const text = '## 长任务台账（磁盘持久化，跨轮/跨对话有效）\n'
    + `任务 ${s.id}：${s.title}\n目标：${s.goal}\n状态：${s.status}\n`
    + (plan ? `计划：\n${plan}\n` : '')
    + `验收：\n${acc}\n`
    + (verified ? verified + '\n' : '')
    + (s.next ? `下一步：${s.next}\n` : '')
    + (last ? `最近检查点：\n${last}\n` : '')
    + '规则：当前文件和真实命令输出是唯一事实源；验收必须用 task_ledger verify 真实执行，不能只在文字里说“已完成”；全部验收通过后才能 close。';
  return text.slice(0, cap);
}

module.exports = {
  VERSION, dataRoot, workspaceKey, activeId, create, checkpoint, recordVerify, close, status, list, promptBlock,
  loadTask, readEvents, integrity, inferCommand, cmdKey, commandMatches,
};
