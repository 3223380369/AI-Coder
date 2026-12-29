(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const m = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null);
  const opened = m.length;
  for (const card of m) {
    const x = [...card.querySelectorAll('button')].find(b => /✕|×/.test((b.innerText || '').trim()));
    if (x) x.click();
    await sleep(400);
  }
  const left = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null).length;
  return { 关闭前弹窗数: opened, 关闭后弹窗数: left };
})()
