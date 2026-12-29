const fs=require('fs');
const p='D:/codeagent/build/settings-ledger.js';
let t=fs.readFileSync(p,'utf8');
const add=[
"  toolFallbackChars: '实测：工具跑完模型不吭声时，不限兜底 1261 字；设 60 只留 94 字',",
"  imageTimeoutSec: '实测：设 10 秒，卡住的网络请求每个 10 秒放弃，两次后改出本地降级图',",
"  codeTaskRepairAttempts: '实测：上限 1 只返工 1 次，上限 3 返工 3 次',",
"  tts: '实测：关着点朗读只提示“先在设置里打开语音朗读”；打开后才调朗读接口并播放',",
"  asrVadModel: '实测：不填用自带 silero_vad；填了自备文件，启动参数里的静音检测路径就是自备那个',",
].join('\n');
t=t.replace('  rerankCtx:', add+'\n  rerankCtx:',1);
fs.writeFileSync(p,t);console.log('ok');
