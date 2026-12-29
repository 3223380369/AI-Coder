(() => {
  const card = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null)[0];
  if (!card) return { 弹窗: '没打开' };
  const rows = [...card.querySelectorAll('*')].filter(e => e.children.length === 0 && /请求/.test(e.innerText || ''));
  const all = (card.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
  const nums = all.filter(s => /请求[\d.]+秒/.test(s));
  const slow = nums.map(s => { const m = s.match(/请求([\d.]+)秒/); return { 行: s, 秒: m ? parseFloat(m[1]) : 0 }; }).sort((a, b) => b.秒 - a.秒);
  return { 条目总数: nums.length, 最慢前五: slow.slice(0, 5), 超一小时条数: slow.filter(x => x.秒 > 3600).length };
})()
