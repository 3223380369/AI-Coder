// 打开设置·联网检索卡片，并滚到检索通道那一段
(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = document.querySelector('.nav-btn[data-view="settings"]');
  if (nav) nav.click();
  await wait(600);
  const btn = document.querySelector('.settings-nav-btn[data-target="card-search"]');
  if (btn) btn.click();
  await wait(700);
  const box = document.getElementById('srcCsdn');
  const anchor = box ? box.closest('.row') : document.getElementById('card-search');
  if (anchor) anchor.scrollIntoView({ block: 'center' });
  await wait(500);
  const checked = {};
  ['srcBing', 'srcSo', 'srcCsdn', 'srcJuejin', 'srcDdg'].forEach((id) => {
    const el = document.getElementById(id);
    checked[id] = el ? el.checked : '不存在';
  });
  return checked;
})()
