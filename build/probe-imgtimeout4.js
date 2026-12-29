const fs=require('fs');
const ws='D:/codeagent/build/imgtimeout-ws';
fs.mkdirSync(ws,{recursive:true});
global.fetch=(url,opts)=>{
  console.log('  [网络被调用] 有没有中止信号：'+!!(opts&&opts.signal));
  return new Promise((_,reject)=>{
    const sig=opts&&opts.signal;
    if(!sig){ setTimeout(()=>reject(new Error('桩：无信号，5秒后放弃')),5000); return; }
    if(sig.aborted) return reject(sig.reason);
    sig.addEventListener('abort',()=>reject(sig.reason||new Error('已中止')));
  });
};
const tool=require('D:/codeagent/pc/tools/image_generate.js');
const store=require('D:/codeagent/pc/core/store.js');
const base=store.getSettingsPlain?store.getSettingsPlain():store.getSettings();
(async()=>{
  const settings=Object.assign({},base,{imageTimeoutSec:10,imageLocalModelDir:'',imageLocalModel:'',imageEngine:'pollinations',imageFallbackKey:'',imageFallback:true,imageApiUrl:'',imageSize:'512x512'});
  const t0=Date.now(); const keep=setInterval(()=>{},1000); setTimeout(()=>{console.log('看门狗：25 秒还没返回');process.exit(0);},25000);
  const r=await tool.run({prompt:'一只橘猫坐在窗台上',size:'512x512'},{workspace:ws,settings});
  console.log('用时 '+((Date.now()-t0)/1000).toFixed(1)+' 秒；'+String(r&&r.output||'').split('\n')[0].slice(0,100));
})();

