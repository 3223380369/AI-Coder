(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  document.querySelector('[data-view="settings"]').click();
  await wait(1800);
  const cb = document.getElementById('setSkillPackEnabled');
  if (!cb) return '找不到技能包开关';
  const before = cb.checked;
  cb.click();
  await wait(1500);
  return '点击前=' + before + ' 点击后=' + document.getElementById('setSkillPackEnabled').checked + ' 提示=' + document.getElementById('toast').textContent;
})()
