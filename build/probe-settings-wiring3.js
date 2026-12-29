// 设置页静态核对（含拆分的面板文件）：保存时读取的控件必须真实存在，页面上有控件也必须会被保存
const fs = require('fs');
const path = require('path');
const root = 'D:/codeagent/pc/renderer';

const htmlFiles = [];
const jsFiles = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p);
    else if (f.endsWith('.html')) htmlFiles.push(p);
    else if (f.endsWith('.js') && p.includes('modules')) jsFiles.push(p);
  }
})(root);

const html = htmlFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n');
const js = jsFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n');

const made = new Set();
for (const m of html.matchAll(/\bid="([A-Za-z0-9_]+)"/g)) made.add(m[1]);
for (const m of js.matchAll(/\bid\s*=\s*["'`]([A-Za-z0-9_]+)["'`]/g)) made.add(m[1]);

const form = fs.readFileSync(path.join(root, 'modules/settings-form.js'), 'utf8');
const start = form.indexOf('function collectSettings(');
const body = start >= 0 ? form.slice(start, start + 40000) : form;
const saved = new Set([...body.matchAll(/\$\('#([A-Za-z0-9_]+)'\)/g)].map(m => m[1]));

const missing = [...saved].filter(id => !made.has(id));
const orphan = [...made].filter(id => /^set[A-Z]/.test(id) && !saved.has(id));

console.log('【保存时读取的控件】' + saved.size + ' 个');
console.log('【页面里真实存在的 id】' + made.size + ' 个（来自 ' + htmlFiles.length + ' 个页面文件）');
console.log('【保存时读取、但页面里找不到】' + (missing.length ? missing.length + ' 个：' + missing.join('、') : '无'));
console.log('【页面里的设置控件、但不会被保存】' + (orphan.length ? orphan.length + ' 个：' + orphan.join('、') : '无'));

// 设置键与控件对照：有设置项却没有对应控件（没入口）的，列出来
const schema = require('D:/codeagent/pc/core/settings-schema');
const keys = Object.keys(schema.DEFAULTS);
const camel = k => 'set' + k.charAt(0).toUpperCase() + k.slice(1);
const noControl = keys.filter(k => !made.has(camel(k)));
console.log('【设置项没有对应输入控件】' + noControl.length + ' 个' + (noControl.length ? '：' + noControl.slice(0, 60).join('、') + (noControl.length > 60 ? ' …' : '') : ''));
