(() => {
  const out = {};
  out.标题 = document.title;
  out.尺寸 = innerWidth + 'x' + innerHeight;
  out.主区文本 = (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, 1200);
  const navs = [...document.querySelectorAll('nav a, nav button, aside button, .rail button, [data-view], [data-route], .tab, [data-page]')];
  out.可点导航 = [...new Set(navs.map(b => (b.innerText || b.textContent || '').trim().replace(/\s+/g, ' ')).filter(Boolean))].slice(0, 40);
  return out;
})()
