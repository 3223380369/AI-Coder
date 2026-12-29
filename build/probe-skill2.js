const fs=require('fs');const p=require('path');
const sk=require('D:/codeagent/pc/core/skill-pack.js');
const src='D:/codeagent/build/skilltest/src2';
fs.mkdirSync(src,{recursive:true});
fs.writeFileSync(p.join(src,'SKILL.md'),'---\nname: 第二个技能\nsummary: 第二个用来验证条数上限的技能\n---\n# 第二个技能\n');
(async()=>{
 await sk.installFromDir(src);
 const items=await sk.list();
 console.log('技能数：'+items.length);
 const all=sk.promptBlock({skillPackEnabled:true,skillPromptLimit:0,skillPromptChars:160});
 const one=sk.promptBlock({skillPackEnabled:true,skillPromptLimit:1,skillPromptChars:160});
 console.log('不限条数 → '+all.length+' 字；只留 1 条 → '+one.length+' 字');
 const tiny=sk.promptBlock({skillPackEnabled:true,skillPromptLimit:0,skillPromptChars:4});
 console.log('每条截 4 字 → '+tiny.length+' 字');
})();
