const fs=require('fs');const path=require('path');
const tb=require('D:/codeagent/pc/core/toolbox.js');
const reg=new Set(tb.all().map(x=>x.name));
const files=fs.readdirSync('D:/codeagent/pc/tools').filter(f=>f.endsWith('.js'));
const missing=files.filter(f=>!reg.has(f.replace(/\.js$/,'')));
console.log('文件数 '+files.length+'，注册数 '+reg.size+'，没有对应工具的脚本：'+(missing.join('、')||'无'));
