'use strict';

// 结构体检：只读扫描，不修改文件。
// 目标不是追求小文件，而是让“层边界、循环依赖、超大热点、工具契约”可被持续观察。
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dirs = ['core', 'tools', 'renderer', 'scripts', 'main'];
const bigWarn = 100 * 1024;

function walk(dir, out) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of ents) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name === '.git') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && /\.(js|html|css)$/.test(e.name)) out.push(p);
  }
}

const files = [];
for (const d of dirs) walk(path.join(root, d), files);
files.push(path.join(root, 'main.js'), path.join(root, 'preload.js'));

const sizes = files.map(p => {
  const st = fs.statSync(p);
  return { p: path.relative(root, p), bytes: st.size, kb: Math.round(st.size / 1024) };
}).sort((a, b) => b.bytes - a.bytes);

const graph = new Map();
for (const p of files.filter(x => x.endsWith('.js'))) {
  const rel = path.relative(root, p);
  const src = fs.readFileSync(p, 'utf8');
  const deps = [];
  const re = /require\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  let m;
  while ((m = re.exec(src))) {
    let target = path.resolve(path.dirname(p), m[1]);
    if (!target.endsWith('.js')) target += '.js';
    if (fs.existsSync(target)) deps.push(path.relative(root, target));
  }
  graph.set(rel, deps);
}

const cycles = [];
const visiting = new Set();
const done = new Set();
const stack = [];
function dfs(node) {
  if (done.has(node)) return;
  if (visiting.has(node)) {
    const i = stack.indexOf(node);
    cycles.push(stack.slice(i).concat(node));
    return;
  }
  visiting.add(node);
  stack.push(node);
  for (const dep of graph.get(node) || []) dfs(dep);
  stack.pop();
  visiting.delete(node);
  done.add(node);
}
for (const node of graph.keys()) dfs(node);

const toolDir = path.join(root, 'tools');
const toolFiles = fs.readdirSync(toolDir).filter(f => f.endsWith('.js') && f !== '_common.js');
const badTools = [];
for (const f of toolFiles) {
  const src = fs.readFileSync(path.join(toolDir, f), 'utf8');
  if (!/module\.exports\s*=/.test(src)) badTools.push(f + '（没有 module.exports）');
}

const layerViolations = [];
for (const [file, deps] of graph) {
  if (!file.startsWith('core' + path.sep) && file !== 'core') continue;
  for (const dep of deps) {
    if (dep.startsWith('renderer' + path.sep)) layerViolations.push(file + ' -> ' + dep);
  }
}

// 渲染层模块契约：每个 modules/*.js 必须被 index.html 在 app.js 之前加载一次。
// 导出 createXxx 的工厂模块不允许在加载阶段直接摸 DOM，否则脚本顺序又会变成隐式依赖。
const rendererDir = path.join(root, 'renderer');
const moduleDir = path.join(rendererDir, 'modules');
const moduleFiles = fs.existsSync(moduleDir)
  ? fs.readdirSync(moduleDir).filter(f => f.endsWith('.js')).sort()
  : [];
const indexHtml = fs.readFileSync(path.join(rendererDir, 'index.html'), 'utf8');
const scriptSrcs = [];
const scriptRe = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
let sm;
while ((sm = scriptRe.exec(indexHtml))) scriptSrcs.push(sm[1].replace(/^\.\.\//, ''));
const appIndex = scriptSrcs.indexOf('app.js');
const moduleIssues = [];
for (const f of moduleFiles) {
  const rel = 'modules/' + f;
  const hits = scriptSrcs.filter(s => s === rel).length;
  if (hits !== 1) moduleIssues.push(rel + '（index.html 引用 ' + hits + ' 次）');
  if (appIndex < 0 || scriptSrcs.indexOf(rel) > appIndex) moduleIssues.push(rel + '（必须在 app.js 之前加载）');
  const src = fs.readFileSync(path.join(moduleDir, f), 'utf8');
  if (/window\.create[A-Za-z0-9_$]+\s*=/.test(src)) {
    if (/^(?:\$\(|document\.)/m.test(src)) moduleIssues.push(rel + '（工厂模块在加载阶段直接访问 DOM）');
    if (!/window\.[A-Za-z0-9_$]+\s*=\s*[A-Za-z0-9_$]+\s*;/.test(src)) moduleIssues.push(rel + '（没有导出工厂）');
  }
}
// 设置面板在 app.js 顶层绑定之前必须完成挂载；固定片段还必须在包里存在。
if (!indexHtml.includes('id="settingsMain"')) moduleIssues.push('settingsMain（index.html 缺少设置面板挂载点）');
const bootIndex = scriptSrcs.indexOf('boot-panels.js');
if (bootIndex < 0) moduleIssues.push('boot-panels.js（index.html 未加载）');
else if (appIndex < 0 || bootIndex > appIndex) moduleIssues.push('boot-panels.js（必须在 app.js 之前加载）');
const panelDir = path.join(rendererDir, 'panels');
for (const f of ['settings-model.html', 'settings-runtime.html', 'settings-data.html']) {
  if (!fs.existsSync(path.join(panelDir, f))) moduleIssues.push('panels/' + f + '（缺失）');
}

console.log('结构体检（只读）');
console.log('文件数：' + files.length + '；工具文件：' + toolFiles.length);
console.log('\n最大热点：');
for (const s of sizes.slice(0, 8)) console.log('  ' + String(s.kb).padStart(4) + ' KB  ' + s.p);
console.log('\n超过 ' + Math.round(bigWarn / 1024) + ' KB 的文件：' + sizes.filter(s => s.bytes > bigWarn).length);
console.log('循环依赖：' + (cycles.length ? cycles.length + ' 条' : '无'));
for (const c of cycles.slice(0, 5)) console.log('  ' + c.join(' -> '));
console.log('层边界违规（core -> renderer）：' + (layerViolations.length ? layerViolations.length + ' 条' : '无'));
for (const v of layerViolations) console.log('  ' + v);
console.log('工具导出异常：' + (badTools.length ? badTools.length + ' 个' : '无'));
for (const b of badTools) console.log('  ' + b);
console.log('渲染模块：' + moduleFiles.length + ' 个；加载契约异常：' + (moduleIssues.length ? moduleIssues.length + ' 条' : '无'));
for (const m of moduleIssues) console.log('  ' + m);

if (process.argv.includes('--strict')) {
  if (cycles.length || layerViolations.length || badTools.length || moduleIssues.length) process.exit(1);
}
