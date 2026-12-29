const fs=require('fs');
const p='D:/codeagent/build/settings-ledger.js';
let t=fs.readFileSync(p,'utf8');
const add=[
"  backupWorkspace: '实测：关掉时包里只有设置和会话、没有工作区；打开且工作区 2MB、上限 10MB 时包里真有工作区文件',",
"  backupWorkspaceCapMb: '实测：上限 1MB 时 2MB 的工作区自动跳过（仍记录 2097163 字节）；改成 10MB 就真打进包里',",
].join('\n');
t=t.replace('  rerankCtx:', add+'\n  rerankCtx:',1);
fs.writeFileSync(p,t);console.log('ok');
