const engines=require('D:/codeagent/pc/core/research-engines.js');
let head='';
const opts={settings:{semanticScholarApiKey:'sch-xyz'},fetchText:async(u,l,h)=>{head=JSON.stringify(h);return JSON.stringify({data:[{title:'论文甲',url:'https://x/a',abstract:'摘要',year:'2024'}]});},log:()=>{}};
(async()=>{
 try{
  const r=await engines.searchSource('semantic','扩散模型',1,opts);
  console.log('返回条数：'+(Array.isArray(r)?r.length:JSON.stringify(r).slice(0,80)));
  console.log('请求头：'+head);
 }catch(e){console.log('失败：'+e.message);}
})();
