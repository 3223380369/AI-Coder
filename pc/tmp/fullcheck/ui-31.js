(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const card = Array.from(document.querySelectorAll('.modal-card')).find(e => e.offsetParent);
  const rows = Array.from(card.querySelectorAll('div')).filter(e => (e.innerText || '').includes('彻底删除'));
  const row = rows[rows.length - 1];
  const btn = Array.from(row.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '恢复');
  if (btn) btn.click();
  await sleep(1800);
  const items = Array.from(document.querySelectorAll('.side-session'));
  const out = {
    点击恢复: btn ? '已点' : '没按钮',
    恢复后会话数: items.length,
    仍显示回收站行: Array.from(card.querySelectorAll('div')).filter(e => (e.innerText || '').includes('彻底删除')).length
  };
  const close = document.querySelector('.modal-card .icon-btn');
  if (close) close.click();
  await sleep(600);
  out.弹层已关闭 = !Array.from(document.querySelectorAll('.modal-card')).some(e => e.offsetParent);
  return out;
})()
