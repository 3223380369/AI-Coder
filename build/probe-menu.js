const http=require('http');
function g(u){return new Promise((s,j)=>{http.get(u,r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>{try{s(JSON.parse(b))}catch(e){j(e)}})})})}
(async()=>{
const l=await g('http://127.0.0.1:9222/json/list');const p=l.find(x=>x.url.includes('index.html'));
const ws=new WebSocket(p.webSocketDebuggerUrl);let i=0;const P=new Map();
ws.addEventListener('message',m=>{const o=JSON.parse(m.data);if(o.id&&P.has(o.id)){P.get(o.id)(o);P.delete(o.id)}});
await new Promise((r,j)=>{ws.addEventListener('open',r);ws.addEventListener('error',j)});
const send=(m,pm)=>new Promise(res=>{const k=++i;P.set(k,res);ws.send(JSON.stringify({id:k,method:m,params:pm}))});
const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,awaitPromise:true,returnByValue:true});return r.result&&r.result.result?r.result.result.value:JSON.stringify(r.result)};
console.log(await ev(`(()=>{
const out=[];
['文件','编辑','帮助'].forEach(t=>{
  const el=[...document.querySelectorAll('*')].find(e=>(e.innerText||'').trim()===t&&e.children.length===0&&e.getBoundingClientRect().width>0);
  out.push(t+' => '+(el? (el.tagName+' id='+el.id+' cls='+el.className+' parent='+(el.parentElement?el.parentElement.tagName+'#'+el.parentElement.id+'.'+el.parentElement.className:'')) : '没找到'));
});
return out.join('\\n');
})()`));
ws.close();process.exit(0);
})();
