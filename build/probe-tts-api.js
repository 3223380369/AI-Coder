const fs=require('fs');
const media=require('D:/codeagent/pc/core/media.js');
const out='D:/codeagent/build/ttsapi/out.wav';
fs.rmSync('D:/codeagent/build/ttsapi',{recursive:true,force:true});fs.mkdirSync('D:/codeagent/build/ttsapi',{recursive:true});
let seen=null;
global.fetch=async(url,opts)=>{seen={url:String(url),auth:(opts&&opts.headers&&opts.headers.authorization)||'',body:opts&&opts.body?String(opts.body).slice(0,200):''};
 const buf=Buffer.concat([Buffer.from('RIFF'),Buffer.alloc(2048)]);const ab=buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength);
 return {ok:true,status:200,headers:{get:()=>'audio/wav'},arrayBuffer:async()=>ab};};
(async()=>{
 try{
  const r=await media.tts('测试一段话',out,{},{ttsEngine:'api',ttsApiUrl:'http://127.0.0.1:1/v1/audio/speech',ttsApiKey:'sk-abc',ttsVoice:'nova',ttsApiTimeoutSec:7,ttsFormat:'wav'});
  console.log('地址：'+(seen&&seen.url));
  console.log('口令头：'+(seen&&seen.auth));
  console.log('音色进请求体：'+/nova/.test((seen&&seen.body)||''));
  console.log('落盘文件存在：'+fs.existsSync(out)+'，大小 '+(fs.existsSync(out)?fs.statSync(out).size:0)+' 字节');
 }catch(e){console.log('失败：'+e.message);}
})();
