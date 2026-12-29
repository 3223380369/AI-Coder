const fs = require('fs');
const p = 'D:/codeagent/build/settings-ledger.js';
let t = fs.readFileSync(p, 'utf8');
const add = [
  "  sandboxNetworkAsk: '实测：先问模式下提示要你确认，确认后放行；改直接拦死连确认也拦',",
  "  memorySummaryRatio: '实测：占比 5% 摘要 814 字，60% 变 1275 字，关掉摘要为 0 字',",
  "  memorySummaryEnabled: '实测：关掉后摘要 0 字',",
  "  checkpointKeep: '实测：连做 6 次快照，按最多留 2 个清理后剩 2 个',",
  "  modelDownloadIdleSec: '实测：设 2 秒，假服务器卡住 2.0 秒后报连接空闲超过 2 秒',",
  "  sandboxBlockNetwork: '实测：关掉后同样的联网命令直接放行',",
].join('\n');
t = t.replace('  rerankCtx:', add + '\n  rerankCtx:', 1);
fs.writeFileSync(p, t);
console.log('ledger updated');
