(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const b = document.querySelector('.nav-btn[data-view="settings"]');
  if (b) b.click();
  await wait(1000);
  const sel = document.querySelector('#setEngine');
  const opts = sel ? Array.from(sel.options).map(o => o.textContent) : [];
  const nav = document.querySelector('.settings-nav-btn[data-target="card-kb"]');
  if (nav) nav.click();
  await wait(600);
  const btn = document.querySelector('#btnUpdateCheck');
  if (btn) { btn.scrollIntoView({ block: 'center' }); btn.click(); }
  await wait(8000);
  return {
    版本显示: document.querySelector('#aboutVer') ? document.querySelector('#aboutVer').textContent : '（没有）',
    引擎下拉选项: opts,
    有没有百度: opts.some(x => x.indexOf('百度') >= 0),
    有没有搜狗: opts.some(x => x.indexOf('搜狗') >= 0),
    语义检索门槛: document.querySelector('#setKbVecMinScore') ? document.querySelector('#setKbVecMinScore').value : '（没有这个控件）',
    检查更新结果: document.querySelector('#updateResult') ? document.querySelector('#updateResult').textContent : '（没有）',
  };
})()
