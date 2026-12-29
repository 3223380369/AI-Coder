'use strict';
const fs = require('fs');
const path = require('path');
const dir = 'D:\\codeagent\\pc\\tools';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js') && f !== '_common.js').sort();
const out = [];
for (const f of files) {
  try {
    const m = require(path.join(dir, f));
    const list = Array.isArray(m) ? m : (Array.isArray(m.tools) ? m.tools : [m]);
    for (const t of list) {
      if (!t || typeof t.name !== 'string') { out.push({ file: f, name: '(无 name)', desc: '' }); continue; }
      out.push({ file: f, name: t.name, desc: String(t.description || '') });
    }
  } catch (e) {
    out.push({ file: f, name: '(加载失败)', desc: e.message });
  }
}
fs.writeFileSync('D:\\codeagent\\pc\\tmp\\tool-list.json', JSON.stringify(out, null, 1), 'utf8');
console.log('文件数=' + files.length + ' 工具数=' + out.length);
for (const t of out) console.log(t.name + ' | ' + t.desc);
