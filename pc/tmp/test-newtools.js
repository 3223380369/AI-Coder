'use strict';
// 真跑一遍新装的三件工具：移动、按行号改、删除。
const fs = require('fs');
const path = require('path');
const toolbox = require('../core/toolbox');

const ws = 'D:\\codeagent\\tmp\\tool-test';
fs.rmSync(ws, { recursive: true, force: true });
fs.mkdirSync(ws, { recursive: true });
fs.writeFileSync(path.join(ws, 'a.txt'), '第一行\n第二行\n第三行\n', 'utf8');

const all = toolbox.all();
const pick = n => all.find(t => t.name === n);
const ctx = { workspace: ws };

(async () => {
  for (const n of ['move_file', 'delete_file', 'apply_patch']) {
    console.log(n + ' 已注册=' + !!pick(n));
  }
  const r1 = await pick('move_file').run({ from: 'a.txt', to: 'sub/b.txt' }, ctx);
  console.log('\n[移动] ok=' + r1.ok + ' ' + JSON.stringify(r1.output));

  const r2 = await pick('apply_patch').run({ path: 'sub/b.txt', start_line: 2, end_line: 2, content: '第二行改过了' }, ctx);
  console.log('\n[按行号改] ok=' + r2.ok + ' ' + JSON.stringify(r2.output));
  console.log('[改后内容] ' + JSON.stringify(fs.readFileSync(path.join(ws, 'sub/b.txt'), 'utf8')));

  const r3 = await pick('delete_file').run({ path: 'sub' }, ctx);
  console.log('\n[删非空目录不声明] ok=' + r3.ok + ' ' + JSON.stringify(r3.output));

  const r4 = await pick('delete_file').run({ path: 'sub', recursive: true }, ctx);
  console.log('\n[删非空目录且声明] ok=' + r4.ok + ' ' + JSON.stringify(r4.output));
  console.log('[目录是否还在] ' + fs.existsSync(path.join(ws, 'sub')));

  const r5 = await pick('delete_file').run({ path: '.' }, ctx);
  console.log('\n[删工作区根] ok=' + r5.ok + ' ' + JSON.stringify(r5.output));

  const r6 = await pick('move_file').run({ from: '../x.txt', to: 'y.txt' }, ctx);
  console.log('\n[越界路径] ok=' + r6.ok + ' ' + JSON.stringify(r6.output));

  console.log('\n工具总数=' + all.length);
})();
