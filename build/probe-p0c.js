const orc=require("D:/codeagent/pc/core/orchestrator.js");
const fs=require("fs");
const ws="D:/codeagent/p0test";
fs.rmSync(ws,{recursive:true,force:true});fs.mkdirSync(ws,{recursive:true});
for(let i=1;i<=12;i++){fs.writeFileSync(ws+"/模块"+i+".js","// 模块"+i+"\nfunction 函数"+i+"(输入){\n  return 输入 + "+i+";\n}\nmodule.exports = { 函数"+i+" };\n");}
const a=orc.selectFiles(ws,"模块1 模块2 模块3 模块4 模块5 模块6",3);
const b=orc.selectFiles(ws,"模块1 模块2 模块3 模块4 模块5 模块6",0);
console.log("候选文件上限设 3 → 给出 "+a.length+" 个："+a.join("、"));
console.log("设 0（不限）→ 给出 "+b.length+" 个");
