(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const inp = document.querySelector('#input');
  inp.value = '把「今天天气很好，适合出门散步」翻译成英文，用翻译工具。';
  inp.dispatchEvent(new Event('input', {bubbles:true}));
  await sleep(300);
  document.querySelector('#btnSend').click();
  return JSON.stringify({sent:true});
})()
