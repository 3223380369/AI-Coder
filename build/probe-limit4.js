const fs = require('fs'); const path = require('path');
const WS = 'D:/codeagent/build/limittest';
fs.rmSync(WS, { recursive: true, force: true }); fs.mkdirSync(WS, { recursive: true });
const T = (n) => require('D:/codeagent/pc/tools/' + n + '.js');
const ctx = (s) => ({ settings: s, workspace: WS });
(async () => {
  const big = 'x'.repeat(3 * 1024 * 1024);
  const w1 = await T('write_file').run({ path: 'big.txt', content: big }, ctx({ writeCapMb: 1 }));
  console.log('① 写上限 1MB → ' + JSON.stringify(w1).slice(0, 120));
  const w2 = await T('write_file').run({ path: 'big.txt', content: big }, ctx({ writeCapMb: 0 }));
  console.log('② 上限 0 → ' + JSON.stringify(w2).slice(0, 100) + ' 落地KB=' + (fs.existsSync(path.join(WS,'big.txt')) ? Math.round(fs.statSync(path.join(WS,'big.txt')).size/1024) : 0));
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(WS, 'f' + i + '.txt'), 'a');
  const l1 = await T('glob_files').run({ pattern: '*.txt' }, ctx({ listCap: 2 }));
  const n1 = (String(l1.output || '').match(/f\d\.txt/g) || []).length;
  const l2 = await T('glob_files').run({ pattern: '*.txt' }, ctx({ listCap: 0 }));
  const n2 = (String(l2.output || '').match(/f\d\.txt/g) || []).length;
  console.log('③ 列目录上限2 → ' + n1 + ' 个；不限 → ' + n2 + ' 个');
})();
