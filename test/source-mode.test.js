'use strict';

// 来源口径：一手优先时，正规来源够两条就不让社区转述站进证据清单；
// 不限来源时一条不剔，只把正规来源排前面。用户点名要官方出处时，不管哪种口径都要把官方排前面。
const assert = require('assert');
const research = require('../core/research');

const items = [
  { url: 'https://zhuanlan.zhihu.com/p/1', title: '踩坑记录', score: 92 },
  { url: 'https://nodejs.org/api/fs.html', title: '文件系统文档', score: 88 },
  { url: 'https://www.jianshu.com/p/2', title: '配置过程', score: 80 },
  { url: 'https://developer.mozilla.org/zh-CN/docs/Web/API', title: '接口参考', score: 76 },
  { url: 'https://blog.csdn.net/x/article/details/1', title: '本地部署', source: 'csdn', score: 70 },
];

const q = '文件读写接口怎么用';

// 默认（没设这个键）＝一手优先：社区转述站被挡在证据清单外，站内直出的社区结果留着
const byDefault = research.rankSourcePool(items, q, {});
assert.strictEqual(byDefault.mode, 'preferPrimary', '默认应为一手优先');
assert.strictEqual(byDefault.pool.length, 3, '默认应只留 2 条正规来源 + 1 条站内直出的社区结果');
assert.ok(!byDefault.pool.some((it) => /zhihu|jianshu/.test(it.url)), '默认不该把知乎/简书这类转述页放进证据');
assert.strictEqual(byDefault.pool[0].url, 'https://nodejs.org/api/fs.html', '默认第一条应是打分最高的正规来源');

// 不限来源：一条都不剔，顺序保持原打分（社区文章按分数自然混排，不会被压到末尾）
const any = research.rankSourcePool(items, q, { researchSourceMode: 'any' });
assert.strictEqual(any.mode, 'any', '应识别为不限来源');
assert.strictEqual(any.pool.length, items.length, '不限来源不该丢掉任何一条');
assert.strictEqual(any.pool[0].url, 'https://zhuanlan.zhihu.com/p/1', '不限来源保持原打分顺序，分最高的在前');
assert.ok(any.pool.some((it) => /jianshu/.test(it.url)), '不限来源要把社区文章带上');
assert.ok(any.pool.some((it) => /nodejs\.org/.test(it.url)), '正规来源也要在');

// 只有社区站时：一手优先退回社区并留提示；不限来源不应报缺一手来源
const onlyFarm = items.filter((it) => /zhihu|jianshu/.test(it.url));
const fallback = research.rankSourcePool(onlyFarm, q, {});
assert.strictEqual(fallback.pool.length, 2, '只有社区站时不能清成空手');
assert.ok(fallback.issues.some((s) => /只找到二手转述站/.test(s)), '应提示只有转述站');
const noIssue = research.rankSourcePool(onlyFarm, q, { researchSourceMode: 'any' });
assert.strictEqual(noIssue.issues.length, 0, '不限来源时不该再报缺一手来源');

// 点名要官方出处：两种口径都要把官方页面排第一
const wantOfficial = research.rankSourcePool(items, '文件读写 官方文档', { researchSourceMode: 'any' });
assert.ok(/nodejs\.org|mozilla\.org/.test(wantOfficial.pool[0].url), '要官方出处时第一条必须是官方页面');

console.log('来源口径测试通过');
