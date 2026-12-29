(() => {
  const card = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null)[0];
  if (!card) return { 弹窗: '没打开' };
  const lines = (card.innerText || '').split('\n').map(s => s.trim()).filter(Boolean);
  const rows = lines.filter(s => /请求\s*[\d.]+\s*秒/.test(s));
  const parsed = rows.map(s => {
    const m = s.match(/请求\s*([\d.]+)\s*秒/);
    const t = s.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/);
    return { 时间: t ? t[1] : '', 秒: m ? parseFloat(m[1]) : 0 };
  });
  return {
    条目数: parsed.length,
    超一小时: parsed.filter(x => x.秒 > 3600),
    最慢三条: parsed.slice().sort((a, b) => b.秒 - a.秒).slice(0, 3),
    现在时间: new Date().toLocaleString('zh-CN')
  };
})()
