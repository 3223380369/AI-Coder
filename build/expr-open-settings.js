// 打开设置页，跳到指定卡片并滚到可见位置
(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  document.querySelector('.nav-btn[data-view="settings"]')?.click();
  await wait(500);
  const target = new URLSearchParams(location.search).get('_t') || 'card-exec';
  const btn = document.querySelector('.settings-nav-btn[data-target="' + target + '"]');
  if (btn) btn.click();
  await wait(600);
  const card = document.getElementById(target);
  if (card) card.scrollIntoView({ block: 'start' });
  await wait(400);
  return card ? ('已定位到 ' + target) : '没找到卡片 ' + target;
})()
