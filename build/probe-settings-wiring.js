// 设置页自检：保存时读取的每个控件 id，页面上必须真的存在；页面上的每个设置控件，也必须真的会被保存
const fs = require('fs');
const path = require('path');

const root = 'D:/codeagent/pc';
const formFile = path.join(root, 'renderer/modules/settings-form.js');
const htmlFile = path.join(root, 'renderer/index.html');
const panelFile = path.join(root, 'renderer/modules/settings-panel.js');

const form = fs.readFileSync(formFile, 'utf8');
const html = fs.readFileSync(htmlFile, 'utf8');
const panel = fs.readFileSync(panelFile, 'utf8');

function idsIn(text) {
  const set = new Set();
  for (const m of text.matchAll(/\$\('#([A-Za-z0-9_]+)'\)/g)) set.add(m[1]);
  return set;
}

const htmlIds = new Set();
for (const m of html.matchAll(/\bid="([A-Za-z0-9_]+)"/g)) htmlIds.add(m[1]);

// 只取 collectSettings 函数体里的选择器，这才是保存时真会读的
const start = form.indexOf('function collectSettings(');
const body = start >= 0 ? form.slice(start, start + 30000) : form;
const savedIds = idsIn(body);
const missing = [...savedIds].filter(id => !htmlIds.has(id));

console.log('【保存时读取的控件】' + savedIds.size + ' 个');
console.log('【页面上实际存在的 id】' + htmlIds.size + ' 个');
console.log('【保存时引用但页面上不存在】' + (missing.length ? missing.length + ' 个：' + missing.join('、') : '无'));

// 页面上的设置类输入控件（id 以 set 开头的）里，有哪些没被保存函数读到
const setIds = [...htmlIds].filter(id => /^set[A-Z]/.test(id));
const notSaved = setIds.filter(id => !savedIds.has(id));
console.log('【页面上的设置控件】' + setIds.length + ' 个，其中不会被保存的：' + (notSaved.length ? notSaved.length + ' 个：' + notSaved.join('、') : '无'));

// 回填：设置页打开时把设置值写回控件的逻辑
const back = panel.indexOf('\$(\'#set');
console.log('【回填函数里引用的控件】' + idsIn(panel).size + ' 个');
const backMissing = [...idsIn(panel)].filter(id => !htmlIds.has(id));
console.log('【回填引用但页面不存在】' + (backMissing.length ? backMissing.length + ' 个：' + backMissing.join('、') : '无'));
