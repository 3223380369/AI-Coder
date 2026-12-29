(() => {
  const out = {};
  const left = [...document.querySelectorAll('div')].filter(e => { const r = e.getBoundingClientRect(); return r.left > 60 && r.left < 340 && r.width > 100 && r.height > 200; });
  const tree = left[0];
  if (tree) {
    const rows = [...tree.querySelectorAll('*')].filter(e => e.children.length === 0 && (e.textContent || '').trim());
    out.树节点 = rows.slice(0, 30).map(e => ({ 文字: (e.innerText || '').trim().slice(0, 40), 类名: String(e.className || '').slice(0, 30) }));
  }
  out.顶栏按钮 = [...document.querySelectorAll('button')].filter(b => { const r = b.getBoundingClientRect(); return r.top < 120 && r.left > 700; }).map(b => (b.innerText || '').trim()).filter(Boolean);
  return out;
})()
