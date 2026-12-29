const cp=require('D:/codeagent/pc/core/checkpoints.js');
const fs=require('fs');
const ws='D:/codeagent/build/cptest';
fs.rmSync(ws,{recursive:true,force:true});fs.mkdirSync(ws,{recursive:true});
fs.writeFileSync(ws+'/a.txt','第一版');
(async()=>{
 for(let i=0;i<6;i++){
   const b=cp.begin({workspace:ws,reason:'第'+i+'次'});
   try{ cp.noteBeforeWrite(ws,'a.txt'); }catch(e){}
   fs.writeFileSync(ws+'/a.txt','第'+i+'版');
   cp.commit();
   await new Promise(r=>setTimeout(r,8));
 }
 const before=cp.list(ws);
 console.log('先做了 '+before.length+' 次快照');
 const dropped=cp.prune(ws,2);
 const after=cp.list(ws);
 console.log('按“最多留 2 个”清理，丢掉 '+dropped+' 个，剩 '+after.length+' 个');
})();
