(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = el => (el ? (el.innerText || el.textContent || '').trim() : '');
  const navs = [...document.querySelectorAll('#settingsNav [data-idx], #settingsNav button, #settingsNav a, #settingsNav .item')].filter(e => e.id !== 'btnSaveSettings');
  navs[0].click();
  await sleep(600);
  const view = document.getElementById('view-settings');
  const kids = [...view.children].map(e => ({ tag: e.tagName, id: e.id, cls: String(e.className).slice(0, 60), 显示: getComputedStyle(e).display, 文字长度: txt(e).length }));
  return JSON.stringify({
    子元素: kids,
    HTML头: view.innerHTML.slice(0, 900)
  }, null, 1);
})()
