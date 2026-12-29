'use strict';
const fs = require('fs');
const p = 'D:/codeagent/pc/tools/web_autotest.js';
let s = fs.readFileSync(p, 'utf8');
const start = s.indexOf('function freePort() {');
const mark = '// 给页面上的可点可填元素编上号';
const end = s.indexOf(mark);
if (start < 0 || end < 0 || end < start) { console.log('定位失败'); process.exit(1); }
const repl = "const { freePort, httpJson, wait, connect } = require('./_cdp');\n\n";
s = s.slice(0, start) + repl + s.slice(end);
s = s.replace("const net = require('net');\n", '')
     .replace("const http = require('http');\n", '')
     .replace("const crypto = require('crypto');\n", '');
fs.writeFileSync(p, s, 'utf8');
console.log('已替换，新长度', s.length);
