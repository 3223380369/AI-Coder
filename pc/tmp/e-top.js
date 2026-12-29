(() => {
  const out = {};
  const tops = [...document.querySelectorAll('button')].filter(b => ['文件','编辑','视图','帮助'].includes((b.innerText || '').trim()));
  out.顶部菜单按钮 = tops.map(b => ({
    文字: (b.innerText || '').trim(),
    展开标记: b.getAttribute('aria-expanded'),
    弹出目标: b.getAttribute('aria-haspopup'),
    类名: String(b.className || '').slice(0, 50),
    外层结构: String(b.parentElement.className || '').slice(0, 50),
    内部元素数: b.getElementsByTagName('*').length
  }));
  out.当前视图 = [...document.querySelectorAll('.nav-btn')].filter(e => /active/.test(e.className || '')).map(e => (e.innerText || '').trim());
  return out;
})()
