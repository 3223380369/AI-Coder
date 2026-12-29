(() => {
  const target = "收据";
  const sel = 'button, a, [role="button"], [role="tab"], [data-view], [data-page], [data-route], summary, label';
  let cands = [...document.querySelectorAll(sel)].filter(e => {
    const t = (e.innerText || e.textContent || '').trim();
    return t === target && e.offsetParent !== null;
  });
  if (!cands.length) {
    cands = [...document.querySelectorAll(sel)].filter(e => {
      const t = (e.innerText || e.textContent || '').trim();
      return t.startsWith(target) && e.offsetParent !== null;
    });
  }
  if (!cands.length) return { 点击: false, 原因: '没找到可点元素', 目标: target };
  cands.sort((a, b) => a.getElementsByTagName('*').length - b.getElementsByTagName('*').length);
  const el = cands[0];
  el.scrollIntoView({ block: 'center' });
  el.click();
  return { 点击: true, 目标: target, 标签: el.tagName, 类名: String(el.className || '').slice(0, 60), 候选数: cands.length };
})()

