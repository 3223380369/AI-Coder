(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const b = document.querySelector('.nav-btn[data-view="settings"]');
  if (b) b.click();
  await wait(900);
  const nav = document.querySelector('.settings-nav-btn[data-target="card-about"]') || document.querySelector('.settings-nav-btn[data-target="card-kb"]');
  if (nav) nav.click();
  await wait(500);
  const btn = document.querySelector('#btnUpdateCheck');
  if (!btn) return { 找到按钮: false };
  btn.scrollIntoView({ block: 'center' });
  btn.click();
  await wait(9000);
  const box = document.querySelector('#updateResult');
  return { 找到按钮: true, 结果文字: box ? box.textContent : '（没有结果框）', 版本显示: document.querySelector('#aboutVer') ? document.querySelector('#aboutVer').textContent : '' };
})()
