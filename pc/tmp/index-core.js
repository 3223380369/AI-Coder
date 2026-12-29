'use strict';
const fs = require('fs');
const path = require('path');
const dir = 'D:\\codeagent\\pc\\core';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.js') && !f.includes('.portable') && !f.endsWith('.v2') && !f.endsWith('.withroutes')).sort();
const out = [];
for (const f of files) {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  const lines = src.split(/\r?\n/);
  const head = [];
  for (const ln of lines.slice(0, 26)) {
    const t = ln.trim();
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) head.push(t.replace(/^\/\*+|\*+\/$/g, '').trim());
  }
  const fns = [];
  const re = /^module\.exports\s*=\s*\{([\s\S]*?)\};?\s*$/m;
  const m = src.match(re);
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const mm = line.match(/^\s*([A-Za-z_$][\w$]*)\s*[,:]/);
      if (mm) fns.push(mm[1]);
    }
  }
  out.push({ file: f, kb: Math.round(src.length / 1024), head: head.filter(Boolean).slice(0, 8).join(' '), exports: fns.slice(0, 24).join(', ') });
}
fs.writeFileSync('D:\\codeagent\\pc\\tmp\\core-index.json', JSON.stringify(out, null, 1), 'utf8');
for (const o of out) {
  console.log('### ' + o.file + ' (' + o.kb + 'KB)');
  if (o.head) console.log('  说明: ' + o.head);
  if (o.exports) console.log('  导出: ' + o.exports);
}
