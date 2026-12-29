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
  console.log('① ' + JSON.stringify(w1).slice(0, 160));
  const w2 = await T('edit_file').run({ path: 'big.txt', content: big }, ctx({ writeCapMb: 0 }));
  console.log('② ' + JSON.stringify(w2).slice(0, 160));
  console.log('文件存在=' + fs.existsSync(path.join(WS, 'big.txt')));
})();
