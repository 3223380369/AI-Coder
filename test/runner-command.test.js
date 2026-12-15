'use strict';

const assert = require('assert');
const runner = require('../core/runner');

(async () => {
  const cases = [
    ['echo ai-coder-cmd-ok', 'ai-coder-cmd-ok'],
    ['node -e "console.log(123)"', '123'],
    ["node -e \"console.log('abc')\"", 'abc'],
    ['node -p "1+1"', '2'],
  ];
  for (const [cmd, expected] of cases) {
    const r = await runner.runCommand(cmd, __dirname, 30000);
    assert.strictEqual(r.ok, true, `${cmd} 应执行成功：${r.output}`);
    assert.ok(r.output.includes(expected), `${cmd} 输出应包含 ${expected}，实际：${r.output}`);
  }
  const failed = await runner.runCommand('node -e "process.exit(7)"', __dirname, 30000);
  assert.strictEqual(failed.ok, false, '非零退出码必须被识别为失败');
  assert.strictEqual(failed.code, 7, '必须保留真实退出码');
  console.log('command runner checks passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
