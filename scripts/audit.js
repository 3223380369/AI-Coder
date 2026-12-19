'use strict';

// 静态体检：语法、工具清单、重名、路径边界回归。
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const problems = [];
const notes = [];

function jsFiles(dir) {
  const out = [];
  const walk = (d) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents) {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'tmp' || e.name === 'runtime') continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.endsWith('.js')) out.push(p);
    }
  };
  walk(dir);
  return out;
}

const sourceFiles = jsFiles(root).filter(f => !f.includes(`${path.sep}scripts${path.sep}`));
for (const f of sourceFiles) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) problems.push('语法失败：' + path.relative(root, f) + ' ' + (r.stderr || '').split('\n').slice(0, 2).join(' '));
}
notes.push('语法检查：' + sourceFiles.length + ' 个 JS 文件');

// 工具清单：只 require，不执行 run
const toolsDir = path.join(root, 'tools');
const names = new Map();
for (const f of fs.readdirSync(toolsDir).filter(x => x.endsWith('.js') && x !== '_common.js')) {
  let mod;
  try { mod = require(path.join(toolsDir, f)); } catch (e) {
    problems.push('工具加载失败：' + f + ' · ' + e.message);
    continue;
  }
  const list = Array.isArray(mod) ? mod : (Array.isArray(mod.tools) ? mod.tools : [mod]);
  for (const t of list) {
    if (!t || typeof t.name !== 'string' || typeof t.run !== 'function') { problems.push('工具格式错误：' + f); continue; }
    if (!t.parameters || t.parameters.type !== 'object') problems.push('工具参数不是 object：' + t.name);
    if (names.has(t.name)) problems.push('工具重名：' + t.name + '（' + names.get(t.name) + ' / ' + f + '）');
    names.set(t.name, f);
  }
}
notes.push('工具注册：' + names.size + ' 个');

// 路径边界回归（不动真实文件）
const runner = require(path.join(root, 'core', 'runner'));
const base = path.join(root, 'tmp', 'audit-workspace');
const inside = runner.guardCommand('node "' + path.join(base, 'ok.js') + '"', base, { agent: true });
const escape = runner.guardCommand('node "' + path.join(root, 'tmp', 'audit-workspace-evil', 'x.js') + '"', base, { agent: true });
if (!inside.ok) problems.push('边界回归：工作区内路径被误拦');
if (escape.ok) problems.push('边界回归：相似前缀路径未被拦截');

// store 的路径边界（包含 Windows 大小写）
const store = require(path.join(root, 'core', 'store'));
try { store.safeJoin(base, 'sub'); } catch (_) { problems.push('store 边界：合法子路径被误拦'); }
try { store.safeJoin(base, path.join('..', 'audit-workspace-evil', 'x')); problems.push('store 边界：越界路径未被拦截'); } catch (_) {}
if (process.platform === 'win32') {
  try { store.safeJoin(base, 'SUB'); } catch (_) { problems.push('store 边界：Windows 大小写路径被误拦'); }
}

// 下载工具边界
const dl = require(path.join(toolsDir, 'download_file.js'));
const dlRun = dl.run || (dl.tools && dl.tools[0] && dl.tools[0].run);
async function checkDownload() {
  if (typeof dlRun !== 'function') return;
  const p = path.join(root, 'tmp', 'audit-workspace');
  const escapePath = path.join(root, 'tmp', 'audit-workspace-evil', 'x.bin');
  const r = await dlRun({ url: 'https://example.com/x', path: path.relative(p, escapePath) }, { workspace: p, settings: {} });
  if (r && r.ok) problems.push('下载边界：相似前缀路径未被拦截');
}

// 设置项覆盖：DEFAULTS 中的可持久化字段必须都能在 UI 收集，且 app.js 引用的 id 必须存在
try {
  const { DEFAULTS } = require(path.join(root, 'core', 'settings-schema'));
  const appSrc = fs.readFileSync(path.join(root, 'renderer', 'app.js'), 'utf8');
  const formSrc = fs.readFileSync(path.join(root, 'renderer', 'modules', 'settings-form.js'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  const panelDir = path.join(root, 'renderer', 'panels');
  const panelSrc = fs.existsSync(panelDir)
    ? fs.readdirSync(panelDir).filter(f => f.endsWith('.html')).sort()
      .map(f => fs.readFileSync(path.join(panelDir, f), 'utf8')).join('\n')
    : '';
  const collect = formSrc.match(/function collectSettings\(\)\s*\{\s*return \{([\s\S]*?)\n  \};\n\}/);
  if (!collect) problems.push('设置覆盖：无法解析 collectSettings');
  else {
    const keys = Array.from(collect[1].matchAll(/^\s{4}([A-Za-z0-9_]+):/gm)).map(m => m[1]);
    const internal = new Set(['version', 'modelDirs', 'workspace', 'theme', 'toolPack']);
    for (const k of Object.keys(DEFAULTS)) {
      if (internal.has(k)) continue;
      if (!keys.includes(k)) problems.push('设置覆盖：' + k + ' 未在 UI 收集中');
    }
  }
  const ids = new Set(Array.from((htmlSrc + '\n' + panelSrc).matchAll(/\bid="([^"]+)"/g)).map(m => m[1]));
  const uiSrc = appSrc + '\n' + formSrc;
  for (const m of uiSrc.matchAll(/\$\('#([^']+)'\)/g)) {
    if (!ids.has(m[1])) problems.push('设置覆盖：界面对话框引用的 #' + m[1] + ' 在界面片段中不存在');
  }
  notes.push('设置项：' + Object.keys(DEFAULTS).length + ' 个默认字段，UI 收集与 id 引用已检查');
} catch (e) {
  problems.push('设置覆盖检查失败：' + e.message);
}

(async () => {
  await checkDownload();
  console.log('项目体检');
  for (const n of notes) console.log('  · ' + n);
  if (problems.length) {
    console.error('\n发现 ' + problems.length + ' 个问题：');
    for (const p of problems) console.error('  ✗ ' + p);
    process.exit(1);
  }
  console.log('\n通过：没有发现语法、工具清单或路径边界问题。');
})().catch(e => { console.error(e); process.exit(1); });
