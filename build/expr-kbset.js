(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const b = document.querySelector('.nav-btn[data-view="settings"]');
  if (b) b.click();
  await wait(900);
  const nav = document.querySelector('.settings-nav-btn[data-target="card-kb"]');
  if (nav) nav.click();
  await wait(600);
  const el = document.querySelector('#setKbVecMinScore');
  const box = el ? el.closest('.row') : null;
  if (box) box.scrollIntoView({ block: 'center' });
  await wait(400);
  return {
    控件在不在: !!el,
    显示的值: el ? el.value : '（找不到控件）',
    所在行文字: box ? box.textContent.trim() : '（找不到行）',
    语义检索门槛说明: document.querySelector('#setKbVecMinScore') ? document.querySelector('#setKbVecMinScore').getAttribute('placeholder') : '',
  };
})()
