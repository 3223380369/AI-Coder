(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const inp = document.getElementById('promptInput');
  const setVal = (el, v) => {
    const d = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    d.set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  setVal(inp, 'echo 终端复验-中文');
  await sleep(200);
  const okBtn = Array.from(document.querySelectorAll('.modal-actions button')).find(b => (b.innerText || '').trim() === '确定');
  okBtn.click();
  await sleep(3000);
  const out = document.querySelector('#console');
  return { 终端文本: out ? out.textContent : '(找不到终端)' };
})()
