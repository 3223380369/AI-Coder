// 记忆摘要占比：同样的历史，占比设大与设小，摘要字数应不同；关掉就不出摘要
const mem = require('D:/codeagent/pc/core/memory.js');
const list = [];
for (let i = 0; i < 40; i++) {
  list.push({ role: i % 2 ? 'assistant' : 'user', content: '第' + i + '轮：我们要把设置项全部验证完，不能抽查。' + '细节'.repeat(20) });
}
const small = mem.summarize(list, { memorySummaryRatio: 0.05 }, 8192);
const big = mem.summarize(list, { memorySummaryRatio: 0.6 }, 8192);
const off = mem.summarize(list, { memorySummaryEnabled: false }, 8192);
console.log('占比 5% → 摘要 ' + small.length + ' 字');
console.log('占比 60% → 摘要 ' + big.length + ' 字');
console.log('关掉摘要开关 → ' + off.length + ' 字');
