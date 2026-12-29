// 按步骤驱动真实功能，每步换一个标签，最后统计“哪个功能读了哪些设置”
const fs = require('fs');
const { execFileSync } = require('child_process');

const LABEL = 'D:/codeagent/build/label.txt';
const TMP = 'D:/codeagent/build/_step.js';

const steps = [
  ['设置页全部分区', `(async()=>{const s=(ms)=>new Promise(r=>setTimeout(r,ms));document.querySelector('.nav-btn[data-view="settings"]').click();await s(400);for(const b of document.querySelectorAll('.settings-nav-btn')){b.click();await s(180);}return '分区='+document.querySelectorAll('.settings-nav-btn').length;})()`],
  ['工具执行', `(async()=>{const r=await window.api.invoke('run:command',{command:'echo 测试输出'});return JSON.stringify(r).slice(0,160);})()`],
  ['沙箱体检', `(async()=>{const a=await window.api.invoke('sandbox:doctor');const b=await window.api.invoke('container:doctor');return (JSON.stringify(a)+'|'+JSON.stringify(b)).slice(0,200);})()`],
  ['联网搜索', `(async()=>{const r=await window.api.invoke('research:search',{query:'深圳今天天气'});return JSON.stringify(r).slice(0,200);})()`],
  ['搜索通道', `(async()=>{const r=await window.api.invoke('net:channels');return JSON.stringify(r).slice(0,160);})()`],
  ['知识库检索', `(async()=>{const r=await window.api.invoke('kb:search','离线备份怎么做');return JSON.stringify(r).slice(0,120);})()`],
  ['记忆与收据', `(async()=>{const a=await window.api.invoke('memory:list');const b=await window.api.invoke('receipts:recent');return (JSON.stringify(a)+'|'+JSON.stringify(b)).slice(0,200);})()`],
  ['语音合成', `(async()=>{try{const r=await window.api.invoke('tts:speak',{text:'测试一句话'});return JSON.stringify(r).slice(0,160);}catch(e){return '失败:'+String(e).slice(0,100);}})()`],
  ['环境与更新', `(async()=>{const a=await window.api.invoke('env:check');const b=await window.api.invoke('update:check');return (JSON.stringify(a)+'|'+JSON.stringify(b)).slice(0,200);})()`],
  ['技能与角色', `(async()=>{const a=await window.api.invoke('skills:list');const b=await window.api.invoke('roles:list');return (JSON.stringify(a)+'|'+JSON.stringify(b)).slice(0,200);})()`],
  ['模型推荐', `(async()=>{const a=await window.api.invoke('models:advice');const b=await window.api.invoke('models:profile');return (JSON.stringify(a)+'|'+JSON.stringify(b)).slice(0,200);})()`],
  ['抓取与MCP', `(async()=>{const a=await window.api.invoke('renderFetch:test');const b=await window.api.invoke('mcp:probe');return (JSON.stringify(a)+'|'+JSON.stringify(b)).slice(0,200);})()`],
  ['备份与检查', `(async()=>{const a=await window.api.invoke('check:run');return JSON.stringify(a).slice(0,160);})()`],
];

(async () => {
  const results = [];
  for (const [label, expr] of steps) {
    fs.writeFileSync(LABEL, label, 'utf8');
    await new Promise((r) => setTimeout(r, 900));
    fs.writeFileSync(TMP, expr, 'utf8');
    let out = '';
    try {
      out = execFileSync('node', ['D:/codeagent/build/probe-all5.js', TMP], { encoding: 'utf8', timeout: 180000 });
    } catch (e) {
      out = 'ERR ' + String(e.message).slice(0, 80);
    }
    results.push('[' + label + '] ' + String(out).trim().slice(0, 120));
    console.log(results[results.length - 1]);
    await new Promise((r) => setTimeout(r, 700));
  }
  fs.writeFileSync('D:/codeagent/build/drive-summary.txt', results.join('\n'), 'utf8');
})();
