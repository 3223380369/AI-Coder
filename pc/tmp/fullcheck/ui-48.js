(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) { nav.click(); await sleep(1500); }
  const btn = Array.from(document.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '加载模型' && e.offsetParent);
  if (btn) btn.click();
  const snaps = [];
  for (let i = 0; i < 10; i++) {
    await sleep(5000);
    const s = ((document.querySelector('.statusbar') || {}).innerText || '').replace(/\s+/g, ' ');
    snaps.push(s.slice(0, 40));
    if (/已加载/.test(s)) break;
  }
  const nav2 = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav2) nav2.click();
  await sleep(1200);
  return { 过程: snaps };
})()
