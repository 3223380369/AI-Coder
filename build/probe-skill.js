const fs=require('fs');const p=require('path');
const sk=require('D:/codeagent/pc/core/skill-pack.js');
const src='D:/codeagent/build/skilltest/src';
fs.rmSync('D:/codeagent/build/skilltest',{recursive:true,force:true});
fs.mkdirSync(src,{recursive:true});
fs.writeFileSync(p.join(src,'SKILL.md'),'---\nname: 测试技能\nsummary: 用来看看技能提示是否按设置截断\n---\n# 测试技能\n说明文字。\n');
(async()=>{
 const r=await sk.installFromDir(src);
 console.log('装技能：'+(r&&r.ok?'成功 '+r.id:'失败 '+JSON.stringify(r).slice(0,120)));
 const items=await sk.list();
 console.log('现在技能数：'+items.length);
 const on=sk.promptBlock({skillPackEnabled:true,skillPromptLimit:0,skillPromptChars:160});
 const off=sk.promptBlock({skillPackEnabled:false,skillPromptLimit:0,skillPromptChars:160});
 const tiny=sk.promptBlock({skillPackEnabled:true,skillPromptLimit:0,skillPromptChars:10});
 console.log('技能提示 开 → '+on.length+' 字；关 → '+off.length+' 字；每条截 10 字 → '+tiny.length+' 字');
 console.log('截 10 字样例：'+tiny.split('\n')[0]);
})();
