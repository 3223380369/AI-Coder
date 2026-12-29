const orc=require("D:/codeagent/pc/core/orchestrator.js");
const fs=require("fs");
const ws="D:/codeagent/build/p0test";
fs.rmSync(ws,{recursive:true,force:true});fs.mkdirSync(ws,{recursive:true});
for(let i=1;i<=12;i++){fs.writeFileSync(ws+"/文件"+i+".txt","内容"+i);}
(async()=>{
 const a=orc.selectFiles(ws,"文件1 文件2 文件3 文件4 文件5 文件6",3);
 const b=orc.selectFiles(ws,"文件1 文件2 文件3 文件4 文件5 文件6",0);
 console.log("候选文件上限设 3 → 给出 "+a.length+" 个；设 0（不限）→ 给出 "+b.length+" 个");
 let seen=null;
 await orc.managerPlan({base:{},complete:async(bs,msgs,st)=>{seen=st;return JSON.stringify({goal:"x",steps:["a"],risks:[]})},settings:{p0SubMaxTokens:1234,maxTokens:9999},userText:"改一下文件1",workspace:ws});
 console.log("子任务输出上限设 1234 → 传给子任务的输出上限是 "+seen.maxTokens);
})();
