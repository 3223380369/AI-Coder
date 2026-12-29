const fs=require('fs');
const p='D:/codeagent/build/settings-ledger.js';
let t=fs.readFileSync(p,'utf8');
const add=[
"  researchKbToRemote: '实测：不发远程时跳过知识库；打开后知识库检索 3 次',",
"  researchKbResults: '实测：设 3，每次知识库检索都取 3 条',",
"  researchCriticRounds: '实测：设 2 时评审出现 2 轮；设 0 没有评审',",
"  researchCitationRepairAttempts: '实测：设 1 时回答被修到能通过引用校验；设 0 同一问被判未通过',",
"  searchPlanner: '实测：自动档先试搜索辅助模型并提示回退；主模型档不试辅助模型',",
"  researchOfficialRoots: '实测：上限 1 时探 2 个地址 2 个站点；上限 3 时探 21 个地址 3 个站点',",
"  researchTries: '实测：尝试上限 2 时只探 2 个地址；40 时探 21 个',",
"  musicGenServicePort: '实测：设 18199，启动参数里的端口就是 18199',",
"  musicGenDevice: '实测：设 cpu，启动参数里的设备就是 cpu',",
"  workspace: '实测：工作区指到 A/B 就解析到 A/B，不设才回落到数据目录',",
"  gpuBackend: '实测：切回内置 CPU 运行时，写回的显卡后端就是 cpu',",
"  testTimeoutSec: '实测：设 10 秒，30 秒的命令跑到 10.2 秒被掐断',",
].join('\n');
t=t.replace('  rerankCtx:', add+'\n  rerankCtx:',1);
fs.writeFileSync(p,t);console.log('ok');
