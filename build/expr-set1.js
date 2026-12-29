(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const nav = document.querySelector('.nav-btn[data-view="settings"]');
  if (nav) nav.click();
  await wait(800);
  const sub = document.querySelector('.settings-nav-btn[data-target="card-kb"]');
  if (sub) sub.click();
  await wait(500);
  const top = document.querySelector('#setKbTopN');
  const thr = document.querySelector('#setKbVecMinScore');
  const before = { 每轮注入条数: top ? top.value : '没有控件', 语义检索门槛: thr ? thr.value : '没有控件' };
  if (top) { top.value = '3'; top.dispatchEvent(new Event('input', { bubbles: true })); top.dispatchEvent(new Event('change', { bubbles: true })); }
  if (thr) { thr.value = '0.9'; thr.dispatchEvent(new Event('input', { bubbles: true })); thr.dispatchEvent(new Event('change', { bubbles: true })); }
  await wait(200);
  const hintBefore = document.querySelector('#saveHint') ? document.querySelector('#saveHint').textContent : '';
  const btn = document.querySelector('#btnSaveSettings');
  if (btn) btn.click();
  await wait(2000);
  return {
    改之前: before,
    改之后控件显示: { 每轮注入条数: top ? top.value : '', 语义检索门槛: thr ? thr.value : '' },
    点保存前的提示: hintBefore,
    保存后页面提示: document.querySelector('#saveHint') ? document.querySelector('#saveHint').textContent : '（没有提示区）',
  };
})()
