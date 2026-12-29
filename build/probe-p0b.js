const orc=require("D:/codeagent/pc/core/orchestrator.js");
const fs=require("fs");
const ws="D:/codeagent/build/p0test2";
fs.rmSync(ws,{recursive:true,force:true});fs.mkdirSync(ws,{recursive:true});
for(let i=1;i<=12;i++){fs.writeFileSync(ws+"/模块"+i+".js","function f"+i+"(){return "+i+"}\n");}
const a=orc.selectFiles(ws,"模块1 模块2 模块3 模块4 模块5 模块6",3);
const b=orc.selectFiles(ws,"模块1 模块2 模块3 模块4 模块5 模块6",0);
console.log("候选文件上限设 3 → 给出 "+a.length+" 个："+a.join("、"));
console.log("设 0（不限）→ 给出 "+b.length+" 个");
