(() => {
  const card = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null)[0];
  if (!card) return { 弹窗: '没打开' };
  const t = card.innerText || '';
  return { 长度: t.length, 原文: t.slice(0, 1600) };
})()
