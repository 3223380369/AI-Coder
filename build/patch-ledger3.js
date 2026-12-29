const fs=require('fs');
const p='D:/codeagent/build/settings-ledger.js';
let t=fs.readFileSync(p,'utf8');
const add=[
"  p0FileLimit: '实测：设 3 只挑 3 个候选文件，设 0 挑全部 12 个',",
"  p0SubMaxTokens: '实测：设 1234，传给子任务的输出上限就是 1234',",
].join('\n');
t=t.replace('  rerankCtx:', add+'\n  rerankCtx:',1);
fs.writeFileSync(p,t);console.log('ok');
