(async () => {
  const cards = ['card-model','card-special','card-library','card-remote','card-engine','card-inference','card-tools','card-skills','card-exec','card-search','card-workspace','card-kb'];
  const out = [];
  for (const id of cards) {
    const card = document.getElementById(id);
    if (!card) continue;
    const inputs = Array.from(card.querySelectorAll('input'));
    for (const inp of inputs) {
      if (inp.type === 'checkbox' || inp.type === 'radio' || inp.type === 'range') continue;
      if (inp.value && String(inp.value).trim()) continue;
      let box = inp.parentElement;
      let labelText = '';
      for (let i = 0; i < 3 && box; i++) {
        const t = Array.from(box.childNodes).filter(n => n.nodeType === 3 || (n.nodeType === 1 && n.tagName !== 'INPUT')).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
        if (t) { labelText = t; break; }
        box = box.parentElement;
      }
      out.push({ 分组: id, 控件: inp.id || '(无ID)', 标签: labelText.slice(0, 40) });
    }
  }
  return { 总数: out.length, 明细: out };
})()
