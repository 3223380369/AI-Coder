(() => {
  const panels = [...document.querySelectorAll('aside, .panel, .right-panel, section')].filter(e => e.offsetParent !== null);
  const right = panels.filter(e => e.getBoundingClientRect().left > 950);
  const t = right.map(e => (e.innerText || '').trim()).sort((a, b) => b.length - a.length)[0] || '';
  return { 右栏文本: t.slice(0, 600) };
})()
