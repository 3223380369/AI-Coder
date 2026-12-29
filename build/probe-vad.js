const fs=require('fs');
const ae=require('D:/codeagent/pc/core/audio-engine.js');
const ws='D:/codeagent/build/vad-ws';fs.mkdirSync(ws,{recursive:true});
const wav=ws+'/a.wav';fs.writeFileSync(wav,Buffer.alloc(2000));
const fakeVad=ws+'/假vad.bin';fs.writeFileSync(fakeVad,'x');
const model='D:/codeagent/dl/asr/qwen3-asr-1.7b-q8_0.gguf';
(async()=>{
  const base={asrLocalModel:model,asrLocalVad:true,asrVadModel:'',asrLocalBackend:'cpu',asrLocalThreads:2};
  let r=await ae.runSpeech('asr',base,{audio:wav},{workspace:ws,settings:base,onStatus:()=>{}});
  console.log('没填静音检测文件时：'+(r.error||r.output||'').split('\n')[0].slice(0,90));
  const s2=Object.assign({},base,{asrVadModel:fakeVad});
  r=await ae.runSpeech('asr',s2,{audio:wav},{workspace:ws,settings:s2,onStatus:()=>{}});
  console.log('填了文件之后：'+(r.error||r.output||'').split('\n')[0].slice(0,90));
})();
