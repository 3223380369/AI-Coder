// 验证文件读写上限、代码索引上限、任务台账、设计指引等设置真的起作用
const fs = require('fs');
const path = require('path');
const WS = 'D:/codeagent/build/limittest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

const T = (n) => require('D:/codeagent/pc/tools/' + n + '.js');
const ctx = (s) => ({ settings: s, workspace: WS });

(async () => {
  // 写文件上限
  const big = 'x'.repeat(3 * 1024 * 1024);
  const w1 = await T('edit_file').run({ path: 'big.txt', content: big }, ctx({ writeCapMb: 1 }));
  console.log('① 写上限 1MB，写 3MB → ' + String(w1.output || w1.error).slice(0, 60));
  const w2 = await T('edit_file').run({ path: 'big.txt', content: big }, ctx({ writeCapMb: 0 }));
  console.log('② 写上限 0（不限）→ ' + String(w2.output || w2.error).slice(0, 60) + '，落地 ' + Math.round((fs.existsSync(path.join(WS, 'big.txt')) ? fs.statSync(path.join(WS, 'big.txt')).size : 0) / 1024) + 'KB');

  // 读文件上限
  const r1 = await T('_common') && null;
  const readTool = require('D:/codeagent/pc/tools/read_file.js');
  const r2 = await readTool.run({ path: 'big.txt' }, ctx({ readCapMb: 1, readPageChars: 0 }));
  console.log('③ 读上限 1MB，读 3MB → ' + String(r2.output || r2.error).slice(0, 80).replace(/\s+/g, ' '));
  const r3 = await readTool.run({ path: 'big.txt' }, ctx({ readCapMb: 0, readPageChars: 200 }));
  console.log('④ 单页 200 字 → ' + String(r3.output || r3.error).slice(0, 60).replace(/\s+/g, ' '));

  // 列目录条数上限
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(WS, 'f' + i + '.txt'), 'a');
  const l1 = await require('D:/codeagent/pc/tools/glob_files.js').run({ pattern: '*.txt' }, ctx({ listCap: 2 }));
  const n = (String(l1.output || '').match(/f\d\.txt/g) || []).length;
  console.log('⑤ 列表上限 2，目录里 6 个 → 列出 ' + n + ' 个，提示：' + String(l1.output || '').slice(0, 50).replace(/\s+/g, ' '));

  // 任务台账开关
  const ledger = require('D:/codeagent/pc/core/task-ledger.js');
  const a = await ledger.add({ title: '测试条目' }, ctx({ taskLedgerEnabled: false, taskLedgerDir: path.join(WS, 'ledger') }));
  console.log('⑥ 台账关着时记一条 → ' + JSON.stringify(a).slice(0, 80));
  const b = await ledger.add({ title: '测试条目' }, ctx({ taskLedgerEnabled: true, taskLedgerDir: path.join(WS, 'ledger') }));
  console.log('⑦ 台账开着时记一条 → ' + JSON.stringify(b).slice(0, 80) + '，文件在：' + fs.existsSync(path.join(WS, 'ledger')));

  // 代码索引上限
  const idx = require('D:/codeagent/pc/core/code-index.js');
  const i1 = await idx.build({ workspace: WS, settings: { codeMaxFiles: 2, codeIndexTimeoutSec: 5 } });
  console.log('⑧ 索引上限 2 个文件 → ' + JSON.stringify(i1).slice(0, 120));
})();
