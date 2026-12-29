(async () => {
  const nav = document.querySelector('.nav-btn[data-view="settings"]');
  nav && nav.click();
  await new Promise(r=>setTimeout(r,500));
  const btns = [...document.querySelectorAll('.settings-nav-btn')];
  for (const b of btns) { b.click(); await new Promise(r=>setTimeout(r,150)); }
  const el = document.querySelector('#setMusicGenLoadTimeout');
  if (!el) return '新版控件没找到';
  const card = el.closest('.card') || el.closest('section');
  const title = card ? (card.querySelector('h2,h3,.card-title') || {}).innerText : '';
  el.scrollIntoView({ block: 'center' });
  await new Promise(r=>setTimeout(r,300));
  return '找到控件，所在卡片=' + (title||'未识别') + '，当前值=' + el.value + '，占位=' + el.placeholder;
})()
