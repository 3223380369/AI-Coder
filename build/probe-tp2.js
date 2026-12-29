process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';
const fs=require('fs');
const toolbox=require('./core/toolbox.js');
console.log('用户工具目录：'+toolbox.userDir());
(async()=>{
  const r=await toolbox.ensureOptional({toolPackUrl:'https://localhost:18443/manifest.json'},true);
  console.log(JSON.stringify(r));
})();
