const fs = require('fs');
const path = require('path');
const WS = 'D:/codeagent/build/limittest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });
const T = (n) => require('D:/codeagent/pc/tools/' + n + '.js');
const ctx = (s) => ({ settings: s, workspace: WS });

(async () => {
  const big = 'x'.repeat(3 * 1024 * 1024);
  const w1 = await T('edit_file').run({ path: 'big.txt', content: big }, ctx({ writeCapMb: 1 }));
  console.log('① 写上限 1MB，写 3MB → ' + String(w1.output || w1.error).slice(0, 60));
  const w2 = await T('edit_file').run({ path: 'big.txt', content: big }, ctx({ writeCapMb: 0 }));
  console.log('② 写上限 0（不限）→ ' + String(w2.output || w2.error).slice(0, 50) + '，落地 ' + Math.round(fs.statSync(path.join(WS, 'big.txt')).size / 1024) + 'KB');

  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(WS, 'f' + i + '.txt'), 'a');
  const l1 = await T('glob_files').run({ pattern: '*.txt' }, ctx({ listCap: 2 }));
  const n1 = (String(l1.output || '').match(/f\d\.txt/g) || []).length;
  const l2 = await T('glob_files').run({ pattern: '*.txt' }, ctx({ listCap: 0 }));
  const n2 = (String(l2.output || '').match(/f\d\.txt/g) || []).length;
  console.log('③ 列表上限 2 → 列出 ' + n1 + ' 个；不限 → ' + n2 + ' 个');

  const ledger = require('D:/codeagent/pc/core/task-ledger.js');
  console.log('④ 台账功能导出：' + Object.keys(ledger).join(','));
})();
