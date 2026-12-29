const tl=require('D:/codeagent/pc/core/task-ledger.js');
const ws='D:/codeagent/pc';
(async()=>{
 console.log('活动台账：'+tl.activeId({},ws));
 const on=tl.promptBlock({taskLedgerEnabled:true,taskLedgerInjectChars:6000},ws);
 const off=tl.promptBlock({taskLedgerEnabled:false,taskLedgerInjectChars:6000},ws);
 const small=tl.promptBlock({taskLedgerEnabled:true,taskLedgerInjectChars:500},ws);
 console.log('台账提示 开 → '+on.length+' 字；关 → '+off.length+' 字；限 500 字 → '+small.length+' 字');
})();
