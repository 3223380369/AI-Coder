(() => {
  const cands = [...document.querySelectorAll('*')].filter(e => {
    const t = (e.innerText || '').trim();
    const r = e.getBoundingClientRect();
    return t === '设置' && e.children.length === 0 && r.left < 340 && r.top < 140 && r.top > 40;
  });
  return cands.map(e => ({
    标签: e.tagName,
    类名: String(e.className || ''),
    外层类名: String(e.parentElement.className || ''),
    外层标签: e.parentElement.tagName,
    可点: e.parentElement.tagName === 'BUTTON' || e.tagName === 'BUTTON'
  }));
})()
