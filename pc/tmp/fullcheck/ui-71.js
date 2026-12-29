(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('对话'));
  if (nav) nav.click();
  await sleep(500);
  const inp = document.querySelector('#input');
  const setVal = (el, v) => {
    const d = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
    d.set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  setVal(inp, '请详细写一篇关于本地大模型部署的说明，不少于两千字，分十个方面展开');
  await sleep(200);
  document.querySelector('#btnSend').click();
  await sleep(2500);
  const before = {
    光标数: document.querySelectorAll('.cursor').length,
    停止键可见: !document.querySelector('#btnStop').classList.contains('hidden'),
    状态: (document.getElementById('runStatus') || {}).textContent,
  };
  document.querySelector('#btnStop').click();
  await sleep(600);
  const after = {
    光标数: document.querySelectorAll('.cursor').length,
    停止键可见: !document.querySelector('#btnStop').classList.contains('hidden'),
    发送键可见: !document.querySelector('#btnSend').classList.contains('hidden'),
    状态: (document.getElementById('runStatus') || {}).textContent,
    最后一条气泡: (() => { const b = document.querySelectorAll('.msg.assistant .text'); return b.length ? b[b.length - 1].innerText.slice(0, 60) : ''; })(),
  };
  return { 点停止前: before, 点停止后: after };
})()
