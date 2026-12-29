const d=require('D:/codeagent/pc/core/diffusion.js');
const s={videoLocalModelDir:'D:/codeagent/dl/wan21-t2v-1.3b',videoLocalFamily:'wan',videoLocalThreads:6,videoLocalOffload:false,videoLocalVaeTiling:false,videoLocalTemporalTiling:true,videoLocalBackend:'cpu',videoLocalNegative:'糊',videoLocalSteps:9,videoLocalCfg:4.5,videoLocalModel:'D:/codeagent/dl/wan21-t2v-1.3b/wan2.1_t2v_1.3B_fp16.gguf'};
const a=d.buildVideoArgs(s,{prompt:'海浪',width:512,height:288,frames:33,fps:16,negative:'',steps:undefined,cfg:0,seed:7},'D:/codeagent/build/v.mp4');
console.log('参数：'+a.argv.join(' '));
console.log('含省内存到CPU：'+a.argv.includes('--offload-to-cpu')+'；含VAE切片：'+a.argv.includes('--vae-tiling')+'；含时间维切片：'+a.argv.includes('--temporal-tiling'));
console.log('负向来源（设置里的）：'+a.argv[a.argv.indexOf('-n')+1]);
console.log('步数：'+a.argv[a.argv.indexOf('--steps')+1]+'，CFG：'+a.argv[a.argv.indexOf('--cfg-scale')+1]);

