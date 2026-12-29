const fs=require('fs');
const p='D:/codeagent/build/settings-ledger.js';
let t=fs.readFileSync(p,'utf8');
const add=[
"  asrMmproj: '实测：填了多模态文件，启动语音转写服务时就带上这个文件',",
"  searchCtx: '实测：设 6144，搜索服务按 6144 起；设 0 自动给 2048',",
"  toolPackMaxFiles: '实测：清单 5 条，上限设 2 只落 2 个文件',",
"  toolPackMaxMb: '实测：上限 1M 时 3M 的文件被拒，报“文件超过大小上限”',",
"  toolPackTimeoutSec: '实测：清单慢 3 秒，超时设 1 秒 1.0 秒就放弃；设 10 秒正常拿完',",
].join('\n');
t=t.replace('  rerankCtx:', add+'\n  rerankCtx:',1);
fs.writeFileSync(p,t);console.log('ok');
