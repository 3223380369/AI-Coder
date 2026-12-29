// 来源口径实测：同一批候选，切换“一手优先/不限来源”，看证据池里到底剩哪些
const research = require('D:/codeagent/pc/core/research.js');

const items = [
  { url: 'https://zhuanlan.zhihu.com/p/123', title: '某问题我也踩过这个坑', source: 'bing', score: 92 },
  { url: 'https://nodejs.org/api/fs.html', title: 'File system | Node.js v22 文档', source: 'bing', score: 88 },
  { url: 'https://www.jianshu.com/p/abc', title: '记录一次配置过程', source: 'bing', score: 80 },
  { url: 'https://developer.mozilla.org/zh-CN/docs/Web/API', title: 'Web API 接口参考', source: 'bing', score: 76 },
  { url: 'https://blog.csdn.net/x/article/details/1', title: '本地大模型部署踩坑', source: 'csdn', score: 70 },
];

const show = (r, label) => {
  console.log('【' + label + '】留下 ' + r.pool.length + ' 条，其中转述站 ' + r.farmCount + ' 条');
  r.pool.forEach((it, i) => console.log('   ' + (i + 1) + '. ' + it.url));
  if (r.issues.length) console.log('   提示：' + r.issues.join('；'));
};

const q = 'node 文件读写接口怎么用';

show(research.rankSourcePool(items, q, { researchSourceMode: 'preferPrimary' }), '一手优先');
show(research.rankSourcePool(items, q, { researchSourceMode: 'any' }), '不限来源');
show(research.rankSourcePool(items, q, {}), '没设这个键（走默认）');

// 全是社区站的情况：一手优先应该退回社区并留提示；不限来源不应该有提示
const onlyFarm = items.filter(it => /zhihu|jianshu/.test(it.url));
const a = research.rankSourcePool(onlyFarm, q, { researchSourceMode: 'preferPrimary' });
const b = research.rankSourcePool(onlyFarm, q, { researchSourceMode: 'any' });
console.log('全是转述站时：一手优先留下 ' + a.pool.length + ' 条，提示 ' + JSON.stringify(a.issues));
console.log('全是转述站时：不限来源留下 ' + b.pool.length + ' 条，提示 ' + JSON.stringify(b.issues));

// 点名要官方出处：两种口径都应该把官方排前面
const wantOfficial = research.rankSourcePool(items, 'node 文件读写 官方文档', { researchSourceMode: 'any' });
console.log('要官方出处 + 不限来源：第一条是 ' + wantOfficial.pool[0].url);
