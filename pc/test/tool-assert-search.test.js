'use strict';

// 检索自述核对：模型说“我查了/搜到了”，必须和本轮真实检索次数对得上。
// 这是“联网偷懒、拿旧知识冒充检索结果”的唯一可核对信号，误报会误伤正常回答，所以正反例都要有。
const assert = require('assert');
const ta = require('../core/tool-assert');

function run(text, search, tools) {
  return ta.analyze({ text, tools: tools || [], search });
}

// 1. 一次没搜却说自己查过 —— 必须报
(() => {
  const r = run('我查了最新的行情，检索结果显示目前是 780 元一克。', { calls: 0, successCalls: 0, items: 0 });
  assert.strictEqual(r.level, 'warn');
  assert.ok(/一次检索都没发起/.test(r.note), r.note);
})();

// 2. 搜了但一条没拿到，却说“检索结果显示” —— 必须报
(() => {
  const r = run('根据最新搜索结果，这个型号目前缺货。', { calls: 2, successCalls: 0, items: 0 });
  assert.strictEqual(r.level, 'warn');
  assert.ok(/没有一条可用资料/.test(r.note), r.note);
})();

// 3. 真搜到了，说“检索结果显示” —— 不能报
(() => {
  const r = run('根据最新搜索结果，这个型号目前缺货。', { calls: 2, successCalls: 1, items: 5 });
  assert.strictEqual(r.level, 'none');
})();

// 4. 老实承认没查到 —— 不能报（这是坦白，不是冒充）
(() => {
  const r = run('我没有查到今天的金价，网上资料也没有更新。', { calls: 0, successCalls: 0, items: 0 });
  assert.strictEqual(r.level, 'none');
})();

// 5. 讲检索功能本身 —— 不能报（技术讨论，不是自述搜过）
(() => {
  const r = run('这个联网检索功能的工作方式是先分通道抓取，再做跑题过滤。', { calls: 0, successCalls: 0, items: 0 });
  assert.strictEqual(r.level, 'none');
})();

// 6. 代码块里的检索字样 —— 不能报
(() => {
  const r = run('可以这样写：\n```\n// 我搜索了一下\nsearch(q)\n```\n', { calls: 0, successCalls: 0, items: 0 });
  assert.strictEqual(r.level, 'none');
})();

// 7. 没给检索信息时不做判断，避免历史消息回看时误报
(() => {
  const r = run('我查了最新的行情。', null);
  assert.strictEqual(r.level, 'none');
})();

// 8. 文件类问题仍走原来的提示语，不被检索文案覆盖
(() => {
  const r = run('已写入 notes.md', { calls: 0, successCalls: 0, items: 0 });
  assert.strictEqual(r.level, 'warn');
  assert.ok(/以磁盘上的真实内容为准/.test(r.note), r.note);
})();

console.log('检索自述核对：8 条断言全部通过');
