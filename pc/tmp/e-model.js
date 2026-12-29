(() => {
  const out = {};
  out.弹窗 = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null).map(e => (e.innerText || '').slice(0, 500));
  if (!out.弹窗.length) {
    out.兜底 = [...document.querySelectorAll('*')].filter(e => e.offsetParent !== null && e.children.length === 0 && /加载|启动|卸载/.test((e.innerText || ''))).map(e => (e.innerText || '').trim()).slice(0, 15);
  }
  return out;
})()
