(() => {
  const btns = [...document.querySelectorAll('button')].filter(b => {
    const r = b.getBoundingClientRect();
    return b.offsetParent !== null && r.width > 0 && r.left > 990 && r.top < 120;
  });
  return btns.map(b => ({ 文字: (b.innerText || '').trim(), 类名: String(b.className || ''), 左: Math.round(b.getBoundingClientRect().left), 宽: Math.round(b.getBoundingClientRect().width) }));
})()
