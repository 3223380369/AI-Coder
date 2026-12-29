const sk=require('D:/codeagent/pc/core/skill-pack.js');
(async()=>{
 const items=await sk.list();
 for(const it of items){ if(/测试技能|第二个技能|带说明的技能/.test(it.name)){ const r=sk.remove(it.id); console.log('删掉 '+it.name+'：'+(r&&r.ok)); } }
 console.log('剩余技能：'+(await sk.list()).length);
})();
