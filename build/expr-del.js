(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  document.querySelector('[data-view="code"]').click();
  await wait(700);
  // 在文件树里找到 冒烟网页.html 并点击打开
  const opened = [...document.querySelectorAll('#fileTree *')].find(e => (e.textContent||'').trim().endsWith('冒烟网页.html') && e.children.length === 0);
  if (!opened) return '文件树里没找到目标文件';
  opened.click();
  await wait(1200);
  const name = document.getElementById('editorName').textContent;
  document.getElementById('btnDeleteFile').click();
  await wait(600);
  const ask = document.getElementById('confirmText').textContent.slice(0, 40);
  const modalShown = !document.getElementById('confirmModal').classList.contains('hidden');
  document.getElementById('confirmOk').click();
  await wait(1500);
  return '打开的标题=' + name + ' ‖ 确认框出现=' + modalShown + '（' + ask + '）‖ 删完提示=' + document.getElementById('toast').textContent + ' ‖ 剩余条目=' + document.getElementById('fileTree').children.length;
})()
