(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  // 加载模型
  const snav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('设置'));
  if (snav) snav.click();
  await sleep(700);
  const lb = Array.from(document.querySelectorAll('button')).filter(b => (b.innerText || '').trim() === '加载模型' && b.offsetParent !== null);
  if (lb.length) lb[0].click();
  let ok = false;
  for (let i = 0; i < 30; i++) {
    await sleep(2000);
    if (((document.getElementById('statusModel') || {}).textContent || '').includes('已加载')) { ok = true; break; }
  }
  const ph = {};
  for (const id of ['setImageLocalRuntime','setMusicLocalRuntime','setMusicPython','setAsrAlignModel','setAsrVadModel']) {
    const el = document.getElementById(id);
    ph[id] = el ? el.placeholder : '(无)';
  }
  return { 模型已加载: ok, 占位说明: ph };
})()
