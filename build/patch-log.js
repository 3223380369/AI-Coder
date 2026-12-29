const fs = require('fs');
let s = fs.readFileSync('build/probe-readlog2.js', 'utf8');
s = s.replace("  row.val = v;", "  row.val = v;\n  if (!row.stack) row.stack = String(new Error().stack).split('\\n').slice(2, 5).join(' | ').slice(0, 220);");
fs.writeFileSync('build/probe-readlog2.js', s, 'utf8');
console.log('已加调用栈记录');
