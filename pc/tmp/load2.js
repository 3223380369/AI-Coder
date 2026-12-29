(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const b = document.querySelector('#btnLoadModel');
  if (!b) return JSON.stringify({error:'无加载按钮'});
  b.click();
  return JSON.stringify({clicked:true});
})()
