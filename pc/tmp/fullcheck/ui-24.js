(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {};
  const clickText = async (t) => {
    const b = Array.from(document.querySelectorAll('button')).find(e => (e.innerText || '').trim() === t && e.offsetParent);
    if (!b) return '没这个按钮';
    b.click(); await sleep(1500); return '点了';
  };
  out.点生成 = await clickText('生成');
  out.点生成后弹层 = Array.from(document.querySelectorAll('.modal-card, .pop, .menu, .panel, .gen-panel')).filter(e => e.offsetParent).map(e => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 200));
  const closeBtn = document.querySelector('.modal-card .icon-btn');
  if (closeBtn) { closeBtn.click(); await sleep(800); }
  out.关闭后还有弹层 = Array.from(document.querySelectorAll('.modal-card')).filter(e => e.offsetParent).length;
  return out;
})()
