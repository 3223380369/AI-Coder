(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const btn = document.querySelector('#btnLoadModel');
  if (!btn) return JSON.stringify({error:'找不到加载按钮'});
  btn.click();
  return JSON.stringify({clicked:true, text:btn.textContent.trim()});
})()
