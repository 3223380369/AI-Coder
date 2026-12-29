const fs=require('fs');const path=require('path');
const multiEdit=require('D:/codeagent/pc/tools/multi_edit.js');
const WS='D:/codeagent/build/limittest2';
fs.rmSync(WS,{recursive:true,force:true});fs.mkdirSync(WS,{recursive:true});
fs.writeFileSync(path.join(WS,'改我.txt'),'一二三四五');
const edits=[['一','壹'],['二','贰'],['三','叁'],['四','肆'],['五','伍']].map(([a,b])=>({path:'改我.txt',old:a,new:b}));
(async()=>{
 let r=await multiEdit.run({edits},{settings:{multiEditMaxOps:3,writeCapMb:2},workspace:WS});
 console.log('上限 3 对 5 处 → '+(r.ok?'改了':'拒绝：'+String(r.output).slice(0,40)));
 r=await multiEdit.run({edits},{settings:{multiEditMaxOps:10,writeCapMb:2},workspace:WS});
 console.log('上限 10 → '+(r.ok?'改成功，内容 '+fs.readFileSync(path.join(WS,'改我.txt'),'utf8'):'失败：'+String(r.output).slice(0,60)));
})();
