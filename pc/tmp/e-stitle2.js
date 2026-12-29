(() => {
  const side = document.querySelector('.settings-nav') || document.querySelector('aside');
  const out = {};
  const cands = [...document.querySelectorAll('*')].filter(e => {
    const t = (e.innerText || '').trim();
    const r = e.getBoundingClientRect();
    return t === '设置' && r.left > 60 && r.left < 260 && r.top < 130 && r.top > 40;
  });
  out.候选 = cands.slice(0, 5).map(e => ({ 标签: e.tagName, 类名: String(e.className || ''), 子元素数: e.children.length, 宽: Math.round(e.getBoundingClientRect().width), 高: Math.round(e.getBoundingClientRect().height) }));
  return out;
})()
