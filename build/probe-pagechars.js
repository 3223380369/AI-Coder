const ap=require("D:/codeagent/pc/core/agent-parse.js");
const text=Array.from({length:80},(_,i)=>"第"+(i+1)+"行：这是一段用来测试分页字数的内容").join("\n");
const a=ap.paginateText(text,1,0);
const b=ap.paginateText(text,1,300);
console.log("不限字数：一次返回 "+a.output.length+" 字，共 "+a.total+" 行");
console.log("设 300 字：一次返回 "+b.output.length+" 字，下一页从第 "+b.next+" 行开始");
