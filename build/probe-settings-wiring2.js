// 设置页静态核对：代码里真正生成的控件 id 与保存时读取的 id 是否一一对上
const fs = require('fs');
const path = require('path');
const root = 'D:/codeagent/pc/renderer';

const files = ['modules/settings-panel.js', 'modules/settings-form.js', 'modules/model-roles.js', 'modules/engines.js', 'modules/media-tools.js', 'app.js', 'index.html'];
const all = files.map(f => {
  try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch (_) { return ''; }
}).join('\n');

const form = fs.readFileSync(path.join(root, 'modules/settings-form.js'), 'utf8');
const start = form.indexOf('function collectSettings(');
const body = start >= 0 ? form.slice(start, start + 40000) : form;
const saved = new Set([...body.matchAll(/\$\('#([A-Za-z0-9_]+)'\)/g)].map(m => m[1]));

const made = new Set();
for (const m of all.matchAll(/id="([A-Za-z0-9_]+)"/g)) made.add(m[1]);
for (const m of all.matchAll(/id=\\?"([A-Za-z0-9_]+)\\?"/g)) made.add(m[1]);

const missing = [...saved].filter(id => !made.has(id));
const orphan = [...made].filter(id => /^set[A-Z]/.test(id) && !saved.has(id));

console.log('【保存时读取】' + saved.size + ' 个');
console.log('【代码里生成/存在的控件】' + made.size + ' 个');
console.log('【保存读取但代码里找不到】' + (missing.length ? missing.length + ' 个：' + missing.join('、') : '无'));
console.log('【页面上有设置控件但不会被保存】' + (orphan.length ? orphan.length + ' 个：' + orphan.join('、') : '无'));
