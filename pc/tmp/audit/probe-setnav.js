(() => {
  const txt = el => (el ? (el.innerText || el.textContent || '').trim() : '');
  const nav = [...document.querySelectorAll('#settingsNav [data-idx], #settingsNav button, #settingsNav a, #settingsNav .item')];
  const out = {
    设置分区数: nav.length,
    设置分区: nav.map((e, i) => ({ 序: i, 名: txt(e).slice(0, 20), 标识: e.dataset.idx || e.id || '' })),
    可见分区: [...document.querySelectorAll('.settings-page, .settings-pane, [data-pane]')].map(e => ({ id: e.id, 显示: getComputedStyle(e).display }))
  };
  return JSON.stringify(out, null, 1);
})()
