(() => {
  const out = { buttons: [], nav: [] };
  document.querySelectorAll('[data-page],[data-nav],[data-tab]').forEach(el => {
    out.nav.push({ tag: el.tagName, page: el.dataset.page || '', nav: el.dataset.nav || '', tab: el.dataset.tab || '', text: (el.innerText || '').trim().slice(0, 12) });
  });
  document.querySelectorAll('button,a').forEach(el => {
    const t = (el.innerText || '').trim();
    if (/设置|抓一页|拉取|镜像/.test(t)) out.buttons.push({ id: el.id, text: t.slice(0, 16), cls: el.className });
  });
  return JSON.stringify(out);
})()
