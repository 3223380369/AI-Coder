const dg=require('D:/codeagent/pc/core/design-guide.js');
const sk=require('D:/codeagent/pc/core/skill-pack.js');
const tl=require('D:/codeagent/pc/core/task-ledger.js');
const a=dg.block({designGuideEnabled:true,designGuideStyle:'dark'});
const b=dg.block({designGuideEnabled:false,designGuideStyle:'dark'});
const c=dg.block({designGuideEnabled:true,designGuideStyle:'light'});
console.log('设计规范 开+深色 → '+a.length+' 字；关掉 → '+b.length+' 字；浅色 → '+c.length+' 字');
console.log('深色与浅色内容不同：'+(a!==c));
(async()=>{
 const p1=await sk.promptBlock({skillPackEnabled:true,skillPromptLimit:0,skillPromptChars:160});
 const p2=await sk.promptBlock({skillPackEnabled:false,skillPromptLimit:0,skillPromptChars:160});
 const p3=await sk.promptBlock({skillPackEnabled:true,skillPromptLimit:1,skillPromptChars:40});
 console.log('技能提示 开 → '+String(p1&&p1.length||0)+' 字；关 → '+String(p2&&p2.length||0)+' 字；限 1 条且每条 40 字 → '+String(p3&&p3.length||0)+' 字');
 const t1=tl.promptBlock({taskLedgerEnabled:true,taskLedgerInjectChars:6000});
 const t2=tl.promptBlock({taskLedgerEnabled:false,taskLedgerInjectChars:6000});
 console.log('任务台账 开 → '+String(t1&&t1.length||0)+' 字；关 → '+String(t2&&t2.length||0)+' 字');
})();
