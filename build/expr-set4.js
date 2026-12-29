(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const nav = document.querySelector('.nav-btn[data-view="settings"]');
  if (nav) nav.click();
  await wait(900);
  const kbSub = document.querySelector('.settings-nav-btn[data-target="card-kb"]');
  if (kbSub) kbSub.click();
  await wait(400);
  const out = { 重启后每轮注入条数: document.querySelector('#setKbTopN').value, 重启后语义门槛: document.querySelector('#setKbVecMinScore').value };
  const netSub = document.querySelector('.settings-nav-btn[data-target="card-net"]');
  if (netSub) netSub.click();
  await wait(400);
  const eng = document.querySelector('#setEngine');
  out.重启后默认引擎 = eng ? eng.value : '没有控件';
  if (eng) { eng.value = 'so'; eng.dispatchEvent(new Event('change', { bubbles: true })); }
  await wait(200);
  document.querySelector('#btnSaveSettings').click();
  await wait(1800);
  out.改成360后控件值 = eng ? eng.value : '';
  out.保存提示 = document.querySelector('#saveHint') ? document.querySelector('#saveHint').textContent : '';
  return out;
})()
