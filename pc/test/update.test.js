'use strict';

// 版本比较的单元测试：只验证“谁新谁旧”的判定，不联网。
const assert = require('assert');
const update = require('../core/update');

const c = update._test.compareVer;

// 基本三段比较
assert.strictEqual(c('0.4.7', '0.4.6'), 1, '0.4.7 应比 0.4.6 新');
assert.strictEqual(c('0.4.6', '0.4.7'), -1, '0.4.6 应比 0.4.7 旧');
assert.strictEqual(c('0.4.7', '0.4.7'), 0, '同一个版本应相等');

// 带 v 前缀、带后缀
assert.strictEqual(c('v0.5.0', '0.4.9'), 1, '带 v 前缀也要能比');
assert.strictEqual(c('0.5.0-beta', '0.5.0'), 0, '后缀不参与比较');

// 位数不齐
assert.strictEqual(c('0.5', '0.4.9'), 1, '两位版本号也要能比');
assert.strictEqual(c('1.0', '0.99.99'), 1, '主版本号优先');

// 段位按数字比，不是按字符串比（0.10 要比 0.9 新）
assert.strictEqual(c('0.4.10', '0.4.9'), 1, '0.4.10 应比 0.4.9 新，不能按字符串比');

// 异常输入不能抛错
assert.strictEqual(c('', ''), 0, '两个空串应判相等');
assert.strictEqual(c(null, undefined), 0, '空值不能抛错');
assert.strictEqual(c('乱写', '0.0.1'), -1, '乱写的当作 0，比 0.0.1 旧');

// 拆段函数
const p = update._test.verParts('v0.4.7');
assert.deepStrictEqual(p.slice(0, 3), [0, 4, 7], '拆段应得到 0、4、7');

console.log('版本比较测试通过');
