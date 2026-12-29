(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const card = Array.from(document.querySelectorAll('.modal-card')).find(e => e.offsetParent);
  if (!card) return { 结果: '没有弹层' };
  const rows = Array.from(card.querySelectorAll('div, li, .row, .item')).filter(e => (e.innerText || '').includes('彻底删除'));
  const last = rows[rows.length - 1];
  return {
    回收站行文本: last ? last.innerText.replace(/\s+/g, ' ').slice(0, 200) : '没找到带彻底删除的行',
    该行按钮: last ? Array.from(last.querySelectorAll('button, .link, a, span')).map(e => (e.innerText || '').trim()).filter(Boolean) : [],
    弹层尾部文本: card.innerText.replace(/\s+/g, ' ').slice(-220)
  };
})()
