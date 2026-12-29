const fs=require('fs');
const pm=require('D:/codeagent/pc/core/project-memory.js');
const ws='D:/codeagent/build/memtest2';
fs.rmSync(ws,{recursive:true,force:true});fs.mkdirSync(ws,{recursive:true});
for(let i=1;i<=5;i++){ pm.remember(ws,{projectMemoryMaxItems:2},'fact','第'+i+'条记忆'); }
const b=pm.block(ws,{});
console.log('每记一条就按上限 2 裁剪 → 现在只留 '+(b.match(/\n- /g)||[]).length+' 条：');
console.log(b.split('\n').filter(x=>x.startsWith('- ')).map(x=>x.slice(2,8)).join(' | '));
