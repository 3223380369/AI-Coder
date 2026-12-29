// 设置项全量审计：每个默认键，到底有没有界面、有没有人读、有没有人写。
// 只读不改，输出一张表。
const fs = require('fs');
const path = require('path');

const ROOT = 'D:/codeagent/pc/';
const DEFAULTS = require(ROOT + 'core/settings-schema').DEFAULTS;

// 收集要扫的源文件
const exts = new Set(['.js', '.html']);
const skip = /node_modules|\\dist\\|\\tmp\\|\\proj\\|assets[\\/]/;
const files = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) { if (!skip.test(p)) walk(p); continue; }
    if (exts.has(path.extname(name))) files.push(p);
  }
})(ROOT);

const texts = files.map((f) => ({ f: f.replace(ROOT, ''), t: fs.readFileSync(f, 'utf8') }));

// 保存函数与 schema 自身不算“使用者”
const isDef = (f) => /settings-schema\.js$/i.test(f);
const isForm = (f) => /renderer[\\/]modules[\\/]settings-form\.js$/i.test(f);

function countUses(key) {
  const hits = [];
  const re = new RegExp('[.\\[\'"]' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\'"]?[\\].]?', 'g');
  for (const { f, t } of texts) {
    if (isDef(f)) continue;
    const lines = t.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.includes(key)) continue;
      // 粗略判断这行是不是真的按属性/键名访问
      const pat = new RegExp('(?:[.\\[]|\'|")' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[\\]\'"]|\\b)');
      if (pat.test(line)) hits.push({ f, n: i + 1, line: line.trim().slice(0, 110), form: isForm(f) });
    }
  }
  return hits;
}

const rows = [];
for (const key of Object.keys(DEFAULTS)) {
  const hits = countUses(key);
  const form = hits.filter((h) => h.form);
  const real = hits.filter((h) => !h.form);
  rows.push({
    key,
    default: JSON.stringify(DEFAULTS[key]),
    界面保存: form.length > 0,
    真正读取次数: real.length,
    读取位置: real.slice(0, 2).map((h) => h.f + ':' + h.n).join(' '),
  });
}

const noRead = rows.filter((r) => r.真正读取次数 === 0);
const noForm = rows.filter((r) => !r.界面保存);

console.log('默认设置项总数：' + rows.length);
console.log('');
console.log('【没人读取的键（' + noRead.length + ' 个）】');
for (const r of noRead) console.log('  ' + r.key + ' = ' + r.default + '  界面保存=' + (r.界面保存 ? '有' : '无'));
console.log('');
console.log('【保存函数不收录的键（' + noForm.length + ' 个）】');
for (const r of noForm) console.log('  ' + r.key + ' = ' + r.default + '  被读 ' + r.真正读取次数 + ' 次 ' + r.读取位置);
console.log('');
console.log('【被读但次数很少（1 次）的键数量】：' + rows.filter((r) => r.真正读取次数 === 1).length);
