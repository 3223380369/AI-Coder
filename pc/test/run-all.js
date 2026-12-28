'use strict';

// 一次跑完 test 目录下所有用例文件。
// 以前是 package.json 里手写一长串，新增一个测试很容易忘记加进去，加了也会顺序乱。
// 现在自动扫描：新写的测试放进来就自动纳入，不会漏。

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const dir = __dirname;
const skip = new Set(['run-all.test.js']);
const files = fs.readdirSync(dir)
  .filter(f => f.endsWith('.test.js') && !skip.has(f))
  .sort();

let failed = 0;
const failedNames = [];

for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(dir, f)], { encoding: 'utf8', timeout: 180000 });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0) {
    failed++;
    failedNames.push(f);
    console.log('失败  ' + f);
    if (out.trim()) console.log(out.trim().split(/\r?\n/).slice(0, 20).map(l => '      ' + l).join('\n'));
  } else {
    console.log('通过  ' + f);
  }
}

console.log('\n共 ' + files.length + ' 个测试文件，通过 ' + (files.length - failed) + '，失败 ' + failed);
if (failed) {
  console.log('失败清单：' + failedNames.join('、'));
  process.exit(1);
}
