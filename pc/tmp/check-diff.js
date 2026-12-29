const fs=require('fs');
const s=JSON.parse(fs.readFileSync('C:/Users/Administrator/AppData/Roaming/AICoder/settings.json','utf8'));
const d=require('D:/codeagent/pc/core/diffusion');
console.log(JSON.stringify(d.status(s),null,2));
