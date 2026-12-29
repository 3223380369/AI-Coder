const fs=require('fs');
const p='D:/codeagent/build/settings-ledger.js';
let t=fs.readFileSync(p,'utf8');
const add=[
"  rerankAutoStart: '实测：关着时发联网研究，25 秒内重排端口一直没起；打开后 3 秒就起来了',",
"  rerankLoadTimeoutSec: '实测：设 10 秒，重排服务 3 秒加载完成；改成 1 秒，40 秒内一直没起来（被超时掐掉）',",
].join('\n');
t=t.replace('  rerankCtx:', add+'\n  rerankCtx:',1);
fs.writeFileSync(p,t);console.log('ok');
