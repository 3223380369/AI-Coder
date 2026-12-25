'use strict';

// 中文知识库的关键词打分：老毛病是「整句当一个词」，存进去却搜不到。
// 这里锁住新规则，避免以后又退回只有原文一字不差才命中的写法。
const assert = require('assert');
const kb = require('../core/kb');
const { keywordScore, cnBigrams } = kb._test;

const doc = '公司差旅报销规定：\n一、市内交通凭票报销，单次不超过八十元。\n二、高铁二等座可报销，一等座需部门经理审批。\n三、住宿标准每晚上限四百元，超标部分自理。\n';

// 1. 原文词句出现，应当满分
assert.strictEqual(keywordScore('住宿标准每晚上限四百元', doc), 1);

// 2. 用原文里的词换一种问法，要有分（能进候选）
const s1 = keywordScore('住宿标准每晚上限多少', doc);
assert.ok(s1 > 0.3, '换问法应命中，实际 ' + s1);

// 3. 完全换说法（口语）靠语义，关键词这层不该冒充命中
const s2 = keywordScore('出差住酒店一晚上最多报多少', doc);
assert.ok(s2 < 0.3, '口语换说法不应被关键词算作命中，实际 ' + s2);

// 4. 完全不同的话题必须为 0，不能瞎搭
assert.strictEqual(keywordScore('火星殖民基地的氧气配额', doc), 0);
assert.strictEqual(keywordScore('今天天气怎么样', doc), 0);

// 5. 两字组合要跳过虚字，避免“的了是在”这种组合造成假命中
assert.ok(cnBigrams('的了是在').length === 0, '全是虚字时不该产出组合');
assert.ok(cnBigrams('住宿标准').includes('住宿'), '正常词要切出两字组合');

// 6. 空输入不炸
assert.strictEqual(keywordScore('', doc), 0);
assert.strictEqual(keywordScore('住宿', ''), 0);

// 7. 长文切块：不丢内容，单块不超过限制
const long = Array.from({ length: 40 }, (_, i) => '第' + (i + 1) + '条 这是用来测试切块的段落内容。').join('\n\n');
const chunks = kb.chunkText(long, 200, 40);
assert.ok(chunks.length > 1, '长文要切成多块');
assert.ok(chunks.every(c => c.length <= 200 + 40), '每块不能超长');
assert.ok(chunks.join('').includes('第40条'), '最后一段不能丢');

console.log('知识库关键词打分：全部通过');
