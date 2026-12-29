const tl=require('D:/codeagent/pc/core/task-ledger.js');
const ws='D:/codeagent/build/ledgertest2';
require('fs').rmSync(ws,{recursive:true,force:true});require('fs').mkdirSync(ws,{recursive:true});
(async()=>{
 const c=await tl.create({goal:'测试',plan:[{text:'甲'}],acceptance:[{text:'乙'}]},{workspace:ws,settings:{}});
 console.log('创建返回：'+JSON.stringify(c).slice(0,300));
 console.log('活动台账：'+tl.activeId({},ws));
 const t=tl.loadTask(tl.activeId({},ws),{});
 console.log('读回状态：'+JSON.stringify(t).slice(0,260));
 console.log('提示块：'+tl.promptBlock({taskLedgerEnabled:true,taskLedgerInjectChars:6000},ws).length+' 字');
})();
