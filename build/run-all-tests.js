// 跑全套单测，汇总通过/失败
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = 'D:/codeagent/pc/test';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.test.js')).sort();
let pass = 0;
const fails = [];
for (const f of files) {
  try {
    execFileSync(process.execPath, [path.join(dir, f)], { cwd: 'D:/codeagent/pc', stdio: 'pipe', timeout: 180000 });
    pass++;
  } catch (e) {
    const out = (e.stdout ? e.stdout.toString() : '') + (e.stderr ? e.stderr.toString() : '');
    fails.push({ file: f, tail: out.trim().split('\n').slice(-3).join(' | ').slice(0, 300) });
  }
}
console.log('共 ' + files.length + ' 个，通过 ' + pass + '，失败 ' + fails.length);
fails.forEach(x => console.log('  失败：' + x.file + ' -> ' + x.tail));
process.exit(fails.length ? 1 : 0);
