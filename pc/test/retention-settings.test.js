'use strict';

// 保留期设置：检查点保留个数、收据保留天数都要能从设置里改，而不是写死在代码里。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const checkpoints = require('../core/checkpoints');
const toolbox = require('../core/toolbox');
const { DEFAULTS } = require('../core/settings-schema');

// 1. 默认值存在且合理
assert.strictEqual(Number(DEFAULTS.checkpointKeep), 50, '检查点保留个数默认应为 50');
assert.strictEqual(Number(DEFAULTS.receiptKeepDays), 14, '收据保留天数默认应为 14');
assert.strictEqual(Number(DEFAULTS.ctxWarnPct), 85, '上下文告警阈值默认应为 85');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'keep-'));
const ws = path.join(root, 'ws');
fs.mkdirSync(ws, { recursive: true });
checkpoints.configure(path.join(root, 'data'));

function text(n) {
  const s = String(n);
  return s.slice(-1);
}

// 2. 工具箱按设置里的保留个数裁剪，而不是固定 50
fs.writeFileSync(path.join(ws, 'a.txt'), '0');
const settings = Object.assign({}, DEFAULTS, { checkpointKeep: 2 });

(async () => {
  for (let i = 1; i <= 6; i++) {
    const r = await toolbox.run('edit_file', { path: 'a.txt', old: text(i - 1), new: text(i) }, { workspace: ws, settings });
    assert.ok(r && r.ok, '第 ' + i + ' 次写入失败：' + JSON.stringify(r));
  }
  const list = checkpoints.list(ws, 20);
  assert.strictEqual(list.length, 2, '按设置保留 2 个，实际 ' + list.length);

  // 3. 设置改动后立即生效，不需要重启
  const settings5 = Object.assign({}, DEFAULTS, { checkpointKeep: 5 });
  for (let i = 7; i <= 10; i++) {
    const r = await toolbox.run('edit_file', { path: 'a.txt', old: text(i - 1), new: text(i) }, { workspace: ws, settings: settings5 });
    assert.ok(r && r.ok, '第 ' + i + ' 次写入失败：' + JSON.stringify(r));
  }
  const list5 = checkpoints.list(ws, 20);
  assert.ok(list5.length > 2 && list5.length <= 5, '改成 5 后应保留 3-5 个，实际 ' + list5.length);

  fs.rmSync(root, { recursive: true, force: true });
  console.log('retention-settings PASS');
})().catch(e => {
  console.error(e && e.stack || e);
  process.exit(1);
});
