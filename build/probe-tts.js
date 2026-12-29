const fs=require('fs');
const src=fs.readFileSync('D:/codeagent/pc/renderer/modules/media-tools.js','utf8');
const factory=new Function('module','exports',src);
global.window={}; const m={exports:{}};
factory(m,m.exports);
const create=global.window.createMediaTools;
const calls=[];const toasts=[];
const api={invoke:async(n,a)=>{calls.push(n);return {ok:true,data:'data:audio/wav;base64,AA'};}};
const $=(sel)=>({src:'',play:()=>{calls.push('播放');},innerHTML:'',appendChild:()=>{}});
const state={settings:{tts:false},attachments:[]};
const tools=create({api,$,state,toast:(t)=>toasts.push(t),confirmBox:async()=>true,baseName:(x)=>x,autoGrow:()=>{}});
(async()=>{
  await tools.speak('测试一句话');
  console.log('朗读开关关着时：提示“'+toasts[0]+'”，调用接口 '+calls.length+' 次');
  state.settings.tts=true;
  await tools.speak('测试一句话');
  console.log('打开开关后：调用了 '+calls.join('、'));
})();


