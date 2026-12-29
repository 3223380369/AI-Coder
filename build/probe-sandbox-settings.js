// 沙盒与代码执行相关的设置：参数上限、内联代码上限、超时、改动登记开关
const fs = require('fs');
const path = require('path');
const runCode = require('D:/codeagent/pc/tools/run_code.js');
const WS = 'D:/codeagent/build/sandboxtest';
fs.rmSync(WS, { recursive: true, force: true });
fs.mkdirSync(WS, { recursive: true });

const base = { allowCodeExec: true, sandboxTrackChanges: true, sandboxTrackLimit: 20000, sandboxMaxCodeKb: 1024, sandboxMaxArgs: 50, codeTimeoutSec: 120 };

(async () => {
  // 一、参数上限设 2，传三个参数，脚本只能看到两个
  let r = await runCode.run({ lang: 'node', code: 'console.log(process.argv.slice(2).join(","))', args: ['a', 'b', 'c'] },
    { settings: Object.assign({}, base, { sandboxMaxArgs: 2 }), workspace: WS });
  console.log('参数上限 2 → ' + String(r.output).trim().split('\n').filter(x => x).slice(-1)[0]);

  // 二、内联代码上限设 1KB，两 KB 的代码应被拒
  const big = 'console.log(1);\n' + '// 填充\n'.repeat(300);
  r = await runCode.run({ lang: 'node', code: big }, { settings: Object.assign({}, base, { sandboxMaxCodeKb: 1 }), workspace: WS });
  console.log('代码上限 1KB → ' + (r.ok ? '居然跑了（不符合预期）' : String(r.output).slice(0, 40)));

  // 三、超时设 2 秒，跑 6 秒的命令应被掐断
  const t0 = Date.now();
  r = await runCode.run({ lang: 'node', code: 'const t=Date.now(); while(Date.now()-t<6000){}; console.log("跑完了")' },
    { settings: Object.assign({}, base, { codeTimeoutSec: 2 }), workspace: WS });
  console.log('超时 2 秒 → ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒结束，' + (r.ok ? '正常结束' : '被判超时') + '：' + String(r.output).slice(0, 50));

  // 四、改动登记开：命令新建文件，收据里应能看到
  r = await runCode.run({ lang: 'node', code: 'require("fs").writeFileSync("新建的文件.txt","hello")' },
    { settings: Object.assign({}, base, { sandboxTrackChanges: true }), workspace: WS });
  console.log('登记开 → 改动列表：' + JSON.stringify((r.meta && (r.meta.changed || r.meta.files)) || r.files || '没这个字段'));

  // 五、改动登记关：同样新建文件，不该有改动列表
  r = await runCode.run({ lang: 'node', code: 'require("fs").writeFileSync("另一个文件.txt","hello")' },
    { settings: Object.assign({}, base, { sandboxTrackChanges: false }), workspace: WS });
  console.log('登记关 → 改动列表：' + JSON.stringify((r.meta && (r.meta.changed || r.meta.files)) || r.files || '没这个字段'));
  console.log('实际文件：' + fs.readdirSync(WS).filter(f => f.endsWith('.txt')).join('、'));
})();
