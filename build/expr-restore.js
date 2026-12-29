(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const cb = document.getElementById('setSkillPackEnabled');
  cb.checked = true;
  document.getElementById('btnSaveSettings').click();
  await wait(1500);
  return '已恢复为 ' + cb.checked;
})()
