const fs=require('fs');
const p='D:/codeagent/build/settings-ledger.js';
let t=fs.readFileSync(p,'utf8');
const add=[
"  p0MaxRounds: '实测：设 1 只跑 1 轮（执行事件 2 次）；设 2 跑 2 轮（4 次）；设 50 被无进展保护提前收尾',",
"  p0MaxMinutes: '实测：预算设几毫秒，第 2 轮开头就报“已超过任务时间预算”并停下',",
].join('\n');
t=t.replace('  rerankCtx:', add+'\n  rerankCtx:',1);
fs.writeFileSync(p,t);console.log('ok');
