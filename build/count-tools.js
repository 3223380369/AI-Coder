const tb=require('D:/codeagent/pc/core/toolbox.js');
const all=tb.all();
console.log('注册到的工具数：'+all.length);
console.log(all.map(x=>x.name).join('、'));
