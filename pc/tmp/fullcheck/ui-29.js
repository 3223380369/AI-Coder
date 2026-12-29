(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const btn = Array.from(document.querySelectorAll('button, .small-btn')).find(e => (e.innerText || '').trim() === '查看' && e.offsetParent);
  if (!btn) return { 结果: '没找到查看按钮' };
  btn.click(); await sleep(1500);
  const cards = Array.from(document.querySelectorAll('.modal-card')).filter(e => e.offsetParent);
  return { 弹层数: cards.length, 内容: cards.map(e => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 400)) };
})()
