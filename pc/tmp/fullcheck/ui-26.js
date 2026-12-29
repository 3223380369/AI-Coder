(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const gen = document.querySelector('#btnGen');
  if (!gen) return { 结果: '没有生成按钮' };
  const opts = { bubbles: true, cancelable: true, view: window };
  gen.dispatchEvent(new PointerEvent('pointerdown', opts));
  gen.dispatchEvent(new MouseEvent('mousedown', opts));
  gen.dispatchEvent(new PointerEvent('pointerup', opts));
  gen.dispatchEvent(new MouseEvent('mouseup', opts));
  gen.dispatchEvent(new MouseEvent('click', opts));
  await sleep(1500);
  const pop = Array.from(document.querySelectorAll('.modal-card, .pop, .menu, .popover, .dropdown, [class*="gen"]')).filter(e => e.offsetParent);
  return {
    有反应元素: pop.map(e => ({ 类: (e.className || '').toString().slice(0, 40), 文: (e.innerText || '').replace(/\s+/g, ' ').slice(0, 300) })),
    页面尾部: document.body.innerText.replace(/\s+/g, ' ').slice(-260)
  };
})()
