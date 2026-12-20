'use strict';

const assert = require('assert');
const orchestrator = require('../core/orchestrator');

const sources = [{ title: '研究来源', url: 'https://example.com' }];

assert.strictEqual(orchestrator.shouldBridge({
  text: '联网研究现在最新、最好、最热的 AI harness 项目，把值得借鉴的能力直接补到我们项目里',
  researchDone: true,
  sources,
}), true, '研究后要求落地必须进入代码编排');

assert.strictEqual(orchestrator.shouldBridge({
  text: '帮我研究一下最新 harness 项目有哪些',
  researchDone: true,
  sources,
}), false, '纯研究不应强行改代码');

assert.strictEqual(orchestrator.shouldBridge({
  text: '把研究结论补到项目里',
  researchDone: false,
  sources,
}), false, '没有完成研究不能进入研究到代码桥');

assert.strictEqual(orchestrator.isImplementationRequest('把研究结论补到项目里'), true);
assert.strictEqual(orchestrator.isImplementationRequest('今天天气怎么样'), false);
assert.strictEqual(orchestrator.isLongTask('你好'), false);
assert.strictEqual(orchestrator.isLongTask('联网研究最新 harness 项目，把值得借鉴的能力直接补到项目里'), true);

// 检索台账必须把“本轮资料为什么不可靠”一起落盘（通道整批弃用、只剩二手转述站等），
// 否则事后翻台账只看得到来源清单，查不出一轮检索的质量问题。
const fs = require('fs');
const path = require('path');
const chatSrc = fs.readFileSync(path.join(__dirname, '..', 'main', 'ipc', 'chat.js'), 'utf8');
assert.ok(/appendLedger\([\s\S]{0,600}quality:/.test(chatSrc), '台账落盘必须带检索质量提示字段');

console.log('research-bridge PASS');
