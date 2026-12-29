(() => {
  const t = [...document.querySelectorAll('*')].filter(e => e.getBoundingClientRect().top > 560 && e.getBoundingClientRect().left > 340 && e.children.length === 0);
  const lines = t.map(e => (e.innerText || '').trim()).filter(Boolean);
  return { 终端行: [...new Set(lines)].slice(0, 30) };
})()
