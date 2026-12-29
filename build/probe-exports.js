const dg=require('D:/codeagent/pc/core/design-guide.js');
const sk=require('D:/codeagent/pc/core/skill-pack.js');
const tl=require('D:/codeagent/pc/core/task-ledger.js');
console.log('设计规范导出：'+Object.keys(dg).join(','));
console.log('技能包导出：'+Object.keys(sk).join(','));
console.log('任务台账导出：'+Object.keys(tl).join(','));
