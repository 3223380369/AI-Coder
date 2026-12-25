'use strict';

// 项目记忆：把「这个项目的约定、常用文件、常用命令、长期目标」记在本地，
// 下次开会话直接带上，不用用户再讲一遍。
// 全部本地文件存储，不联网、不调模型；规则抽取 + 模型主动记两种来源。

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const KINDS = { goal: '目标', convention: '约定', file: '常用文件', command: '常用命令', fact: '事实' };

function root(settings) {
  const custom = String((settings && settings.projectMemoryDir) || '').trim();
  if (custom) return custom;
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'AICoder', 'memory');
}

function keyOf(workspace) {
  const ws = String(workspace || '').replace(/\\/g, '/').toLowerCase();
  return crypto.createHash('md5').update(ws || 'default').digest('hex').slice(0, 16);
}

function fileOf(workspace, settings) {
  return path.join(root(settings), keyOf(workspace) + '.json');
}

function load(workspace, settings) {
  const file = fileOf(workspace, settings);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const j = JSON.parse(raw);
    if (j && Array.isArray(j.items)) return { workspace: String(workspace || ''), items: j.items, updatedAt: j.updatedAt || '' };
  } catch (_) {}
  return { workspace: String(workspace || ''), items: [], updatedAt: '' };
}

function save(workspace, settings, data) {
  const file = fileOf(workspace, settings);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = { workspace: String(workspace || ''), updatedAt: new Date().toISOString(), items: (data && data.items) || [] };
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(body, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function maxItems(settings) {
  const n = Number(settings && settings.projectMemoryMaxItems);
  return n > 0 ? n : 60;
}

// 记一条：同类型同内容视为同一条，刷新时间并提到最前面。
function remember(workspace, settings, kind, text) {
  const k = KINDS[kind] ? kind : 'fact';
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return { ok: false, error: '内容为空' };
  const data = load(workspace, settings);
  const items = data.items.filter(x => !(x && x.kind === k && String(x.text || '') === t));
  items.unshift({ kind: k, text: t.slice(0, 400), at: new Date().toISOString() });
  const cap = maxItems(settings);
  data.items = items.slice(0, cap);
  const r = save(workspace, settings, data);
  return Object.assign({ ok: true, kind: k, text: t }, r);
}

// 从用户话里认约定与目标，只在明显是“长期要求”时才记，避免把一次性指令当约定。
const CONVENTION = /(记住|以后都|以后要|今后都|别再|不要用|必须用|统一用|一律|约定|规范是|这个项目用|我们项目|本项目|默认用|固定用)/;
const GOAL = /(目标是|要做成|最终要|需求是|这个项目的目的是|我们要做的是一个)/;
const CLEAN = /^(请|麻烦|帮我|你|记住|记得|以后|今后|从今以后)(一下)?[，,：:\s]*/;

function learnFromUser(workspace, settings, userText) {
  if (settings && settings.projectMemoryEnabled === false) return { ok: true, skipped: true };
  const text = String(userText || '').replace(/\s+/g, ' ').trim();
  if (text.length < 6 || text.length > 600) return { ok: true, skipped: true };
  const out = [];
  if (GOAL.test(text)) out.push(remember(workspace, settings, 'goal', text.replace(CLEAN, '').slice(0, 300)));
  else if (CONVENTION.test(text)) out.push(remember(workspace, settings, 'convention', text.replace(CLEAN, '').slice(0, 300)));
  return { ok: true, saved: out.filter(x => x && x.ok && x.text).length };
}

// 工具跑完顺手记：写过哪些文件、跑过哪些命令。
function learnFromTool(workspace, settings, name, args, result) {
  if (settings && settings.projectMemoryEnabled === false) return { ok: true, skipped: true };
  if (!result || result.ok === false) return { ok: true };
  try {
    if (['write_file', 'edit_file', 'multi_edit'].includes(name)) {
      const p = String((args && (args.path || args.file)) || '').trim();
      if (p) remember(workspace, settings, 'file', p);
      return { ok: true };
    }
    if (name === 'run_command') {
      const c = String((args && (args.command || args.cmd)) || '').split('\n')[0].trim();
      if (c) remember(workspace, settings, 'command', c.slice(0, 160));
      return { ok: true };
    }
  } catch (_) {}
  return { ok: true, skipped: true };
}

// 生成注入到系统提示里的那一段。
function block(workspace, settings) {
  if (settings && settings.projectMemoryEnabled === false) return '';
  const data = load(workspace, settings);
  if (!data.items.length) return '';
  const cap = Number(settings && settings.projectMemoryInjectChars);
  const limit = cap > 0 ? cap : 0;
  const groups = ['goal', 'convention', 'file', 'command', 'fact'];
  const lines = [];
  for (const g of groups) {
    const rows = data.items.filter(x => x && x.kind === g).slice(0, g === 'file' || g === 'command' ? 8 : 6);
    if (!rows.length) continue;
    lines.push(KINDS[g] + '：');
    for (const r of rows) lines.push('- ' + String(r.text || ''));
  }
  if (!lines.length) return '';
  const head = '【项目记忆（以前对话里定下来的事，直接用，不要再问用户）】';
  let body = head + '\n' + lines.join('\n');
  if (limit > 0 && body.length > limit) body = body.slice(0, limit) + '\n…（项目记忆太长，已截断）';
  return body;
}

function list(workspace, settings) {
  const data = load(workspace, settings);
  return { ok: true, workspace: data.workspace, updatedAt: data.updatedAt, count: data.items.length, items: data.items };
}

function clear(workspace, settings, items) {
  if (Array.isArray(items)) return save(workspace, settings, { items });
  return save(workspace, settings, { items: [] });
}

function forget(workspace, settings, kind, text) {
  const data = load(workspace, settings);
  const keep = data.items.filter(it => !(it && it.kind === kind && String(it.text || '') === String(text || '')));
  return save(workspace, settings, { items: keep });
}

module.exports = { remember, learnFromUser, learnFromTool, block, list, clear, forget, fileOf, KINDS };
