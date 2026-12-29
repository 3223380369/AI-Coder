(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const q = '查一下今天的科技新闻，给我三条并标注来源。';
  const inp = document.querySelector('#input');
  if (!inp) return JSON.stringify({error:'找不到输入框'});
  inp.value = q;
  inp.dispatchEvent(new Event('input', {bubbles:true}));
  await sleep(300);
  const btn = document.querySelector('#btnSend');
  if (!btn) return JSON.stringify({error:'找不到发送按钮'});
  btn.click();
  return JSON.stringify({sent:true, q});
})()
