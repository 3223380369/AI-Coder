const apk=require('D:/codeagent/pc/tools/apk_build.js');
(async()=>{
 const t0=Date.now();
 const r=await apk.run({task:'assembleDebug'},{settings:{apkProjectDir:'D:/codeagent/proj',apkBuildTimeoutSec:1,apkTask:'assembleDebug'},workspace:'D:/codeagent/proj'});
 console.log('用时 '+((Date.now()-t0)/1000).toFixed(1)+' 秒 → '+(r.ok?'居然成功了':'返回：'+String(r.output).slice(0,120)));
})();
