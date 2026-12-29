(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const b = [...document.querySelectorAll('button')].find(x => { const r = x.getBoundingClientRect(); return r.top < 60 && r.left > 880 && r.left < 1060 && r.width > 50; });
  if (!b) return { 失败: '找不到模型状态按钮' };
  const 原文 = (b.innerText || '').trim();
  b.click();
  await sleep(1200);
  return {
    按钮原文: 原文,
    弹窗: [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null).map(e => (e.innerText || '').slice(0, 600)),
    下拉: [...document.querySelectorAll('.menu, .dropdown, .popover, [role="menu"]')].filter(e => e.offsetParent !== null).map(e => (e.innerText || '').slice(0, 400))
  };
})()
