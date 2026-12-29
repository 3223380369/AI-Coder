const fs=require('fs');
const b=fs.readFileSync('D:/codeagent/tmp/p0-035-clean/out/ace-step-zh.wav');
if(b.toString('ascii',0,4)!=='RIFF') throw new Error('not RIFF');
let p=12, fmt=null, data=null;
while(p+8<=b.length){const id=b.toString('ascii',p,p+4); const sz=b.readUInt32LE(p+4); const s=p+8; if(id==='fmt ') fmt={audioFormat:b.readUInt16LE(s),channels:b.readUInt16LE(s+2),sampleRate:b.readUInt32LE(s+4),byteRate:b.readUInt32LE(s+8),blockAlign:b.readUInt16LE(s+12),bits:b.readUInt16LE(s+14)}; if(id==='data') data={offset:s,size:sz}; p=s+sz+(sz%2);}
let peak=0,sum=0,n=0;
if(fmt.bits===16){for(let i=data.offset;i<data.offset+data.size;i+=2){const v=b.readInt16LE(i)/32768; peak=Math.max(peak,Math.abs(v)); sum+=v*v;n++;}}
console.log(JSON.stringify({format:fmt,dataSize:data.size,durationSec:(data.size/fmt.byteRate).toFixed(3),peak:peak.toFixed(4),rms:Math.sqrt(sum/n).toFixed(5)},null,2));
