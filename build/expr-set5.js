(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  try { out.程序内部读到的引擎 = (await window.api.invoke('settings:get')).searchEngine; } catch (e) { out.程序内部读到的引擎 = '取不到：' + e.message; }
  const nav = document.querySelector('.nav-btn[data-view="settings"]');
  if (nav) nav.click();
  await wait(800);
  const netSub = document.querySelector('.settings-nav-btn[data-target="card-net"]');
  if (netSub) netSub.click();
  await wait(400);
  const eng = document.querySelector('#setEngine');
  eng.value = 'bing';
  eng.dispatchEvent(new Event('change', { bubbles: true }));
  const kbSub = document.querySelector('.settings-nav-btn[data-target="card-kb"]');
  if (kbSub) kbSub.click();
  await wait(400);
  const top = document.querySelector('#setKbTopN');
  top.value = '4';
  top.dispatchEvent(new Event('input', { bubbles: true }));
  top.dispatchEvent(new Event('change', { bubbles: true }));
  const thr = document.querySelector('#setKbVecMinScore');
  thr.value = '0.65';
  thr.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(200);
  document.querySelector('#btnSaveSettings').click();
  await wait(1800);
  out.恢复后引擎 = eng.value;
  out.恢复后注入条数 = top.value;
  out.恢复后门槛 = thr.value;
  out.保存提示 = document.querySelector('#saveHint') ? document.querySelector('#saveHint').textContent : '';
  return out;
})()
