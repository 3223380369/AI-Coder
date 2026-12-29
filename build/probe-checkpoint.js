const cp=require('D:/codeagent/pc/core/checkpoints.js');
const fs=require('fs');const p=require('path');
const ws='D:/codeagent/build/cptest2';
fs.rmSync(ws,{recursive:true,force:true});fs.mkdirSync(ws,{recursive:true});
(async()=>{
 for(let i=0;i<8;i++){
   fs.writeFileSync(p.join(ws,'a.txt'),'内容'+i);
   cp.begin(ws,{label:'第'+i+'次'});
   cp.noteBeforeWrite(p.join(ws,'a.txt'));
   cp.commit(ws);
   await new Promise(r=>setTimeout(r,30));
 }
 console.log('打点后数量：'+cp.list(ws).length);
 const del=cp.prune(ws,3);
 console.log('保留 3 个后剩余：'+cp.list(ws).length+'，删掉 '+del.length+' 个');
})();
