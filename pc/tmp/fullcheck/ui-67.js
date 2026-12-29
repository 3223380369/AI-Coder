(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('代码'));
  if (nav) nav.click();
  await sleep(500);
  document.querySelector('#btnRunCmd').click();
  await sleep(700);
  const modals = Array.from(document.querySelectorAll('.modal-card, .modal, [class*="modal"]')).filter(m => m.offsetParent !== null);
  const info = modals.map(m => ({
    类名: m.className,
    文本: (m.innerText || '').replace(/\s+/g, ' ').slice(0, 80),
    输入框: Array.from(m.querySelectorAll('input, textarea')).map(i => i.id || i.className || i.tagName),
    按钮: Array.from(m.querySelectorAll('button')).map(b => (b.innerText || '').trim()),
  }));
  return info;
})()
