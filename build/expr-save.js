(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  document.querySelector('[data-view="settings"]').click();
  await wait(1500);
  const cb = document.getElementById('setSkillPackEnabled');
  const before = cb.checked;
  cb.checked = !before;
  document.getElementById('btnSaveSettings').click();
  await wait(2000);
  return '界面值 ' + before + ' → ' + cb.checked + '，保存提示=' + document.getElementById('toast').textContent;
})()
