(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const inp = document.querySelector('#input');
  const send = document.querySelector('#btnSend');
  if (!inp || !send) return JSON.stringify({error:'找不到输入框或发送按钮'});
  inp.value = '把「今天天气很好，适合出门散步」翻译成英文。直接用翻译工具，不要自己翻。';
  inp.dispatchEvent(new Event('input', {bubbles:true}));
  await sleep(300);
  send.click();
  return JSON.stringify({sent:true});
})()
