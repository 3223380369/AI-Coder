const fs=require('fs');const p=require('path');
const sk=require('D:/codeagent/pc/core/skill-pack.js');
const src='D:/codeagent/build/skilltest/src3';
fs.mkdirSync(src,{recursive:true});
fs.writeFileSync(p.join(src,'SKILL.md'),'---\nname: 带说明的技能\ndescription: 这是一段比较长的用途说明，用来验证每条提示的字数上限到底有没有生效\n---\n# 带说明的技能\n');
(async()=>{
 await sk.installFromDir(src);
 const a=sk.promptBlock({skillPackEnabled:true,skillPromptLimit:0,skillPromptChars:160});
 const b=sk.promptBlock({skillPackEnabled:true,skillPromptLimit:0,skillPromptChars:6});
 console.log('每条 160 字 → '+a.length+' 字；每条 6 字 → '+b.length+' 字');
 console.log('截 6 字那版最后一行：'+b.split('\n').slice(-1)[0]);
})();
