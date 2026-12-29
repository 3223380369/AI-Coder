(() => {
  const card = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null)[0];
  if (!card) return { 弹窗: '没打开' };
  const lines = (card.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
  const rows = lines.filter(s => /请求\s*[\d.]+\s*秒/.test(s));
  return {
    条目数: rows.length,
    超一小时: rows.filter(s => { const m = s.match(/请求\s*([\d.]+)\s*秒/); return m && parseFloat(m[1]) > 3600; }),
    全部: rows,
    现在时间: new Date().toLocaleString('zh-CN')
  };
})()
