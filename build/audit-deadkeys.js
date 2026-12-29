// 全量排查：每个设置键在“设置界面之外”被谁引用，找出只存不用的项
const fs = require('fs');
const path = require('path');
const root = 'D:/codeagent/pc';
const schema = require('D:/codeagent/pc/core/settings-schema.js');
const keys = Object.keys(schema.DEFAULTS || schema.defaults || schema);
const skipDirs = ['node_modules', '.git', 'dist', 'tmp', 'test', 'regression', 'docs'];
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) { if (!skipDirs.includes(f)) walk(p); }
    else if (/\.(js|html)$/.test(f)) files.push(p);
  }
})(root);
const rows = [];
for (const k of keys) {
  const hits = [];
  for (const f of files) {
    const rel = path.relative(root, f).replace(/\\/g, '/');
    const s = fs.readFileSync(f, 'utf8');
    if (!s.includes(k)) continue;
    if (rel === 'core/settings-schema.js') continue;
    hits.push(rel);
  }
  rows.push([k, hits]);
}
const onlyForm = rows.filter(([k, h]) => h.length && h.every(x => x === 'renderer/modules/settings-form.js'));
const onlyUi = rows.filter(([k, h]) => h.length && h.every(x => x.startsWith('renderer/')));
const none = rows.filter(([, h]) => h.length === 0);
console.log('总键=' + keys.length);
console.log('只在保存函数里出现=' + onlyForm.length + '：' + onlyForm.map(x => x[0]).join(' '));
console.log('只在界面层出现=' + onlyUi.length + '：' + onlyUi.map(x => x[0]).join(' '));
console.log('全项目都没有=' + none.length + '：' + none.map(x => x[0]).join(' '));
