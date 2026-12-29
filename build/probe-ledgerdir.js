const fs=require('fs');
const tl=require('D:/codeagent/pc/core/task-ledger.js');
const alt='D:/codeagent/build/ledger-alt';
fs.rmSync(alt,{recursive:true,force:true});
const r=tl.create({goal:'验证台账目录设置',acceptance:['台账文件名出现在指定目录']},{taskLedgerDir:alt},'D:/codeagent/build/memtest');
const files=fs.existsSync(alt)?fs.readdirSync(alt,{recursive:true}).filter(x=>String(x).endsWith('.json')):[];
console.log('创建结果：'+(r&&r.ok?'成功':'失败 '+JSON.stringify(r).slice(0,80)));
console.log('指定目录里台账文件：'+files.length+' 个（'+files.slice(0,3).join('、')+'）');
