(() => {
  const out = {};
  const btns = [...document.querySelectorAll('button, input, select')].filter(e => e.offsetParent !== null);
  out.控件 = btns.map(b => ({ 类型: b.tagName, 文字: (b.innerText || b.value || b.placeholder || '').trim().slice(0, 30) })).filter(x => x.文字).slice(0, 50);
  return out;
})()
