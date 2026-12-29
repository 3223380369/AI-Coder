(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const nav = document.querySelector('.nav-btn[data-view="settings"]');
  if (nav) nav.click();
  await wait(700);
  const sub = document.querySelector('.settings-nav-btn[data-target="card-kb"]');
  if (sub) sub.click();
  await wait(400);
  const thr = document.querySelector('#setKbVecMinScore');
  thr.value = '0.65';
  thr.dispatchEvent(new Event('input', { bubbles: true }));
  thr.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(150);
  document.querySelector('#btnSaveSettings').click();
  await wait(1800);
  const hits = await window.api.invoke('kb:search', '猫一天喂几次');
  const off = await window.api.invoke('kb:search', '火星殖民基地的氧气配额');
  const list = ((await window.api.invoke('kb:list')) || {}).docs || [];
  for (const d of list) { if (d.title === '探针橘猫喂养') await window.api.invoke('kb:remove', d.id); }
  return {
    门槛改回: thr.value,
    页面提示: document.querySelector('#saveHint') ? document.querySelector('#saveHint').textContent : '',
    门槛0点65时命中条数: (hits || []).length,
    命中明细: (hits || []).map(h => h.doc.title + ' ' + Math.round((h.score || 0) * 100) / 100),
    跑题问题命中条数: (off || []).length,
    已清理探针资料: list.filter(d => d.title === '探针橘猫喂养').length + ' 份',
  };
})()
