'use strict';

// 模型有时会嘴上说“已写入文件”，但一次写盘工具都没跑。这里锁住这个判断边界。
const test = require('node:test');
const assert = require('assert');
const toolAssert = require('../core/tool-assert');

test('说文件已改但没有写盘 → 判定为自述', () => {
  const r = toolAssert.analyze({ tools: [], text: '已将“第二行追加。”添加至文件末尾。文件：待改文件.md' });
  assert.strictEqual(r.level, 'warn');
  assert.strictEqual(r.claimed, true);
});

test('普通聊天里的“已更新”不算文件改动', () => {
  const r = toolAssert.analyze({ tools: [], text: '今天的计划已更新，晚上早点休息。' });
  assert.strictEqual(r.level, 'none');
});

test('真跑过写盘工具就按正常处理', () => {
  const r = toolAssert.analyze({ tools: [{ tool: 'write_file', result: { ok: true } }], text: '已写入 notes.md' });
  assert.strictEqual(r.level, 'ok');
  assert.strictEqual(r.executed, 1);
});
