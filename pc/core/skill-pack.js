'use strict';

/**
 * 外部技能包（本地安装，不联网）。
 *
 * 一个技能包就是一个目录，里面至少有 SKILL.md。SKILL.md 顶部可以写一段
 * 用 --- 包起来的清单（frontmatter），声明名字、一句话用途、依赖命令、
 * 是否会执行命令 / 写文件 / 联网 / 读密钥。
 *
 * 这里只做“读懂、装进来、核对、给模型看”，不替用户跑脚本：
 * 技能里如果带脚本，仍然要通过沙盒执行，照样走路径锁、命令过滤和审计。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('./store');
const zip = require('./zip');

const DANGER_KEYS = ['exec', 'write', 'network', 'secrets', 'delete'];
const DANGER_TEXT = {
  exec: '会执行命令或脚本',
  write: '会写入工作区文件',
  network: '会访问网络',
  secrets: '会读取密钥或凭据',
  delete: '会删除文件',
};

function root() {
  const dir = path.join(store.dirs().data, 'skills');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function statePath() {
  return path.join(root(), 'state.json');
}

function readState() {
  try {
    const raw = fs.readFileSync(statePath(), 'utf8');
    const obj = JSON.parse(raw);
    return { disabled: Array.isArray(obj.disabled) ? obj.disabled : [] };
  } catch (_) {
    return { disabled: [] };
  }
}

function writeState(st) {
  try {
    fs.writeFileSync(statePath(), JSON.stringify({ disabled: st.disabled || [] }, null, 2), 'utf8');
  } catch (_) {}
}

function slug(name) {
  const s = String(name || '').trim().toLowerCase()
    .replace(/[^\w\u4e00-\u9fff-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return s || '';
}

// ---------- frontmatter ----------

function unquote(v) {
  const s = String(v || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  return s;
}

function splitList(v) {
  const s = unquote(v);
  if (!s) return [];
  const parts = s.replace(/^\[|\]$/g, '').split(/[,\u3001]/);
  return parts.map(x => unquote(x).trim()).filter(Boolean);
}

/**
 * 极简 YAML：只认 key: value、key: [a, b]、以及 key: 下一行起的“- item”列表。
 * 够用于技能清单，不引入第三方解析器，避免打包后原生依赖问题。
 */
function parseFrontmatter(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const lines = src.split(/\r?\n/);
  if (!/^---\s*$/.test(lines[0] || '')) return { data: {}, body: src, hasHeader: false };
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (/^---\s*$/.test(lines[i])) { end = i; break; }
  }
  if (end < 0) return { data: {}, body: src, hasHeader: false };
  const data = {};
  let currentKey = '';
  for (let i = 1; i < end; i++) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const listItem = line.match(/^\s*-\s+(.*)$/);
    if (listItem && currentKey) {
      if (!Array.isArray(data[currentKey])) data[currentKey] = [];
      data[currentKey].push(unquote(listItem[1]).trim());
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim();
    currentKey = key;
    if (!val) { data[key] = []; continue; }
    if (/^\[.*\]$/.test(val)) data[key] = splitList(val);
    else data[key] = unquote(val);
  }
  const body = lines.slice(end + 1).join('\n');
  return { data, body, hasHeader: true };
}

function titleOf(body, fallback) {
  const m = String(body || '').match(/^\s*#\s+(.+)$/m);
  return m ? m[1].trim() : (fallback || '');
}

function normalizeDangers(v) {
  const list = Array.isArray(v) ? v : splitList(v);
  const out = [];
  for (const raw of list) {
    const k = String(raw || '').trim().toLowerCase();
    if (!k) continue;
    if (DANGER_KEYS.includes(k)) { if (!out.includes(k)) out.push(k); continue; }
    // 允许写中文说明，原样保留，界面上当“自定义风险”显示
    if (!out.includes(k)) out.push(k);
  }
  return out;
}

function normalizeList(v) {
  const list = Array.isArray(v) ? v : splitList(v);
  return list.map(x => String(x || '').trim()).filter(Boolean);
}

// ---------- 目录扫描 ----------

function walkFiles(dir, base, out, depth) {
  const d = depth || 0;
  if (d > 8) return;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of ents) {
    if (e.name === '__MACOSX' || e.name === '.git' || e.name === 'node_modules') continue;
    if (e.name === '.installed.json') continue; // 应用自己写的安装记录，不算技能内容
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { walkFiles(full, base, out, d + 1); continue; }
    if (!e.isFile()) continue;
    let size = 0;
    try { size = fs.statSync(full).size; } catch (_) {}
    out.push({ rel: path.relative(base, full).replace(/\\/g, '/'), size, file: full });
  }
}

function pickSkillMd(dir) {
  const direct = path.join(dir, 'SKILL.md');
  if (fs.existsSync(direct)) return direct;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return ''; }
  const lower = ents.find(e => e.isFile() && e.name.toLowerCase() === 'skill.md');
  return lower ? path.join(dir, lower.name) : '';
}

function commandExists(cmd) {
  const name = String(cmd || '').trim();
  if (!name) return false;
  if (/^node(js)?$/i.test(name)) return true; // 自身就是 Node 跑的
  const exts = process.platform === 'win32'
    ? String(process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : [''];
  const dirs = String(process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean);
  const hasExt = /\.[A-Za-z0-9]+$/.test(name);
  for (const d of dirs) {
    for (const ext of (hasExt ? [''] : exts)) {
      try { if (fs.existsSync(path.join(d, name + ext))) return true; } catch (_) {}
    }
  }
  return false;
}

function depsStatus(requires) {
  const list = Array.isArray(requires) ? requires : [];
  return list.map(spec => {
    // 支持 "ffmpeg" 与 "ffmpeg>=4.4" 两种写法；版本号只记录，不做复杂度比较
    const m = String(spec).match(/^([A-Za-z0-9_.@/+-]+)\s*(?:([><=!~]+)\s*([\w.]+))?$/);
    const name = m ? m[1] : String(spec);
    const need = m && m[2] ? (m[2] + m[3]) : '';
    return { spec: String(spec), name, need, ok: commandExists(name) };
  });
}

function inspectDir(dir, opts) {
  const o = opts || {};
  const md = o.mdPath || pickSkillMd(dir);
  if (!md) return { ok: false, error: '这个目录里没有 SKILL.md，不能当技能包' };
  let text = '';
  try { text = fs.readFileSync(md, 'utf8'); } catch (e) { return { ok: false, error: 'SKILL.md 读取失败：' + e.message }; }
  if (text.length > 1024 * 1024) return { ok: false, error: 'SKILL.md 超过 1MB，不像正常技能说明' };
  const parsed = parseFrontmatter(text);
  const data = parsed.data || {};
  const body = parsed.body || '';
  const name = String(data.name || titleOf(body, path.basename(dir))).trim();
  const description = String(data.description || '').trim();
  const id = slug(o.id || data.id || name || path.basename(dir));
  if (!id) return { ok: false, error: '技能缺少可用名字（清单 name 或正文一级标题）' };
  const requires = normalizeList(data.requires);
  const dangers = normalizeDangers(data.danger || data.dangers || data.risk);
  const files = [];
  walkFiles(dir, dir, files, 0);
  const totalBytes = files.reduce((a, f) => a + (f.size || 0), 0);
  const warnings = [];
  if (!parsed.hasHeader) warnings.push('没有清单段，已按正文标题取名，依赖与风险无法声明');
  if (!description) warnings.push('没有一句话用途，模型检索时只能看到名字');
  const scripts = files.filter(f => /(?:^|\/)scripts?\//i.test(f.rel));
  if (scripts.length && !dangers.includes('exec')) warnings.push('带了脚本目录但没声明“会执行命令”，风险未知');
  if (!dangers.length) warnings.push('没有声明任何风险项，安装后按“未声明风险”对待');
  const deps = depsStatus(requires);
  const missing = deps.filter(d => !d.ok).map(d => d.name);
  return {
    ok: true,
    id, name, description,
    version: String(data.version || ''),
    author: String(data.author || ''),
    tags: normalizeList(data.tags || data.tag),
    requires, deps, missing,
    dangers, dangerText: dangers.map(d => DANGER_TEXT[d] || d).join('、'),
    warnings,
    mdPath: md,
    body,
    bodyChars: body.length,
    files: files.map(f => ({ rel: f.rel, size: f.size })),
    fileCount: files.length,
    totalBytes,
    hasScripts: scripts.length > 0,
  };
}

// ---------- 安装 / 卸载 / 导出 ----------

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const ents = fs.readdirSync(src, { withFileTypes: true });
  for (const e of ents) {
    // .installed.json 是本机安装时生成的元数据，搬到别处会在新位置重建，不跟着复制。
    if (e.name === '__MACOSX' || e.name === '.git' || e.name === 'node_modules' || e.name === '.installed.json') continue;
    const from = path.join(src, e.name);
    const to = path.join(dest, e.name);
    if (e.isDirectory()) copyDir(from, to);
    else if (e.isFile()) fs.copyFileSync(from, to);
  }
}

function installFromDir(srcDir, opts) {
  const o = opts || {};
  const src = path.resolve(String(srcDir || ''));
  let st = null;
  try { st = fs.statSync(src); } catch (_) { return { ok: false, error: '来源不存在：' + src }; }
  if (!st.isDirectory()) return { ok: false, error: '请选一个目录（里面要有 SKILL.md）' };
  const md = pickSkillMd(src);
  const info = inspectDir(src, { mdPath: md });
  if (!info.ok) return info;
  const dest = path.join(root(), info.id);
  if (fs.existsSync(dest) && !o.overwrite) {
    return { ok: false, error: '已存在同名技能：' + info.id + '（要覆盖请选择覆盖安装）', exists: true, id: info.id };
  }
  try {
    if (fs.existsSync(dest)) fs.rmSync(dest, { recursive: true, force: true });
    copyDir(src, dest);
  } catch (e) {
    return { ok: false, error: '复制失败：' + e.message };
  }
  // 技能目录里如果多套了一层，把真正的 SKILL.md 提到根上，避免模型读不到
  const moved = pickSkillMd(dest);
  if (!moved) {
    try { fs.rmSync(dest, { recursive: true, force: true }); } catch (_) {}
    return { ok: false, error: '复制后没找到 SKILL.md，安装已回滚' };
  }
  const final = inspectDir(dest, { mdPath: moved });
  if (!final.ok) return final;
  fs.writeFileSync(path.join(dest, '.installed.json'), JSON.stringify({
    id: final.id, name: final.name, installedAt: new Date().toISOString(),
    requires: final.requires, dangers: final.dangers, missing: final.missing,
  }, null, 2), 'utf8');
  return final;
}

function installFromFile(mdFile, opts) {
  const src = path.resolve(String(mdFile || ''));
  let text = '';
  try { text = fs.readFileSync(src, 'utf8'); } catch (e) { return { ok: false, error: '读取失败：' + e.message }; }
  const parsed = parseFrontmatter(text);
  const name = String((parsed.data && parsed.data.name) || titleOf(parsed.body, path.basename(src, '.md'))).trim();
  const id = slug(name);
  if (!id) return { ok: false, error: '文件名或标题无法作为技能名' };
  const dest = path.join(root(), id);
  if (fs.existsSync(dest) && !(opts && opts.overwrite)) {
    return { ok: false, error: '已存在同名技能：' + id, exists: true, id };
  }
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'SKILL.md'), text, 'utf8');
  return inspectDir(dest);
}

function list() {
  const dir = root();
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) {}
  const st = readState();
  const out = [];
  for (const e of ents) {
    if (!e.isDirectory()) continue;
    const full = path.join(dir, e.name);
    const info = inspectDir(full);
    if (!info.ok) {
      out.push({ id: e.name, name: e.name, ok: false, error: info.error, enabled: !st.disabled.includes(e.name) });
      continue;
    }
    out.push({
      id: info.id, name: info.name, description: info.description, version: info.version,
      requires: info.requires, missing: info.missing, dangers: info.dangers, dangerText: info.dangerText,
      warnings: info.warnings, fileCount: info.fileCount, totalBytes: info.totalBytes,
      hasScripts: info.hasScripts, bodyChars: info.bodyChars,
      enabled: !st.disabled.includes(info.id), ok: true,
    });
  }
  out.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return out;
}

function read(id) {
  const safe = slug(id);
  if (!safe || safe !== String(id || '').trim().toLowerCase()) {
    // 允许大小写与空格差异，但最终必须是已有目录
  }
  const dir = path.join(root(), String(id || '').trim());
  if (!dir.startsWith(root() + path.sep)) return { ok: false, error: '技能名不合法' };
  if (!fs.existsSync(dir)) return { ok: false, error: '没有这个技能：' + id };
  const info = inspectDir(dir);
  if (!info.ok) return info;
  return {
    ok: true, id: info.id, name: info.name, description: info.description,
    requires: info.requires, missing: info.missing, dangers: info.dangers,
    dangerText: info.dangerText, files: info.files, body: info.body,
  };
}

function remove(id) {
  const dir = path.join(root(), String(id || '').trim());
  if (!dir.startsWith(root() + path.sep)) return { ok: false, error: '技能名不合法' };
  if (!fs.existsSync(dir)) return { ok: false, error: '没有这个技能：' + id };
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    const st = readState();
    st.disabled = st.disabled.filter(x => x !== id);
    writeState(st);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: '删除失败：' + e.message };
  }
}

function setEnabled(id, on) {
  const dir = path.join(root(), String(id || '').trim());
  if (!dir.startsWith(root() + path.sep) || !fs.existsSync(dir)) return { ok: false, error: '没有这个技能：' + id };
  const st = readState();
  const name = String(id).trim();
  st.disabled = st.disabled.filter(x => x !== name);
  if (!on) st.disabled.push(name);
  writeState(st);
  return { ok: true, id: name, enabled: !!on };
}

function exportTo(id, destDir) {
  const src = path.join(root(), String(id || '').trim());
  if (!src.startsWith(root() + path.sep) || !fs.existsSync(src)) return { ok: false, error: '没有这个技能：' + id };
  const out = path.resolve(String(destDir || ''));
  try {
    fs.mkdirSync(out, { recursive: true });
    const target = path.join(out, path.basename(src));
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    copyDir(src, target);
    return { ok: true, id, path: target };
  } catch (e) {
    return { ok: false, error: '导出失败：' + e.message };
  }
}

// ---------- 整包 zip：一个压缩包带走/装进来 ----------

function zipImport(zipFile, opts) {
  const o = opts || {};
  const got = zip.readFile(String(zipFile || ''));
  if (!got.ok) return { ok: false, error: got.error };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-zip-'));
  try {
    for (const e of got.entries) {
      const target = path.join(tmp, e.name);
      const rel = path.relative(tmp, target);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, e.data);
    }
    // 包内常常多套一层目录（xxx-skill/SKILL.md），要落到真正带说明的那一层
    let srcDir = tmp;
    if (!pickSkillMd(tmp)) {
      let subs = [];
      try { subs = fs.readdirSync(tmp, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name); } catch (_) {}
      const hit = subs.map(n => path.join(tmp, n)).find(d => pickSkillMd(d));
      if (hit) srcDir = hit;
    }
    const result = installFromDir(srcDir, { overwrite: !!o.overwrite });
    return Object.assign({}, result, { zip: String(zipFile), zipFiles: got.entries.length });
  } catch (e) {
    return { ok: false, error: '解包失败：' + e.message };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
  }
}

function exportToZip(id, zipPath) {
  const src = path.join(root(), String(id || '').trim());
  if (!src.startsWith(root() + path.sep) || !fs.existsSync(src)) return { ok: false, error: '没有这个技能：' + id };
  const files = [];
  walkFiles(src, src, files, 0);
  const entries = [];
  for (const f of files) {
    try { entries.push({ name: path.basename(src) + '/' + f.rel, data: fs.readFileSync(f.file) }); } catch (_) {}
  }
  if (!entries.length) return { ok: false, error: '这个技能没有可打包的文件' };
  const w = zip.writeFile(String(zipPath || ''), entries);
  if (!w.ok) return w;
  return { ok: true, id, path: w.path, fileCount: entries.length };
}

// 给模型的技能索引：只放名字和一句话用途，正文按需再读。
function promptBlock(settings) {
  const s = settings || {};
  if (s.skillPackEnabled === false) return '';
  let items = list().filter(x => x.ok && x.enabled);
  if (!items.length) return '';
  const limit = Number(s.skillPromptLimit);
  if (limit > 0) items = items.slice(0, limit);
  const chars = Number(s.skillPromptChars);
  const lines = items.map(x => {
    const desc = String(x.description || '').replace(/\s+/g, ' ').trim();
    const head = '- ' + x.name + (x.dangers.length ? '（' + x.dangerText + '）' : '');
    const tail = desc ? '：' + (chars > 0 ? desc.slice(0, chars) : desc) : '';
    return head + tail;
  });
  return '已安装的本地技能（需要细节时用 skill_read 读全文，不要凭空猜测用法）：\n' + lines.join('\n');
}

module.exports = {
  root, list, read, remove, setEnabled, exportTo, exportToZip,
  installFromDir, installFromFile, installFromZip: zipImport, inspectDir,
  parseFrontmatter, depsStatus, commandExists, promptBlock, slug,
  DANGER_KEYS, DANGER_TEXT,
};
