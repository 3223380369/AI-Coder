(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  // 一、空编辑器点运行 JS
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('代码'));
  if (nav) nav.click();
  await sleep(500);
  document.querySelector('#btnRunJs').click();
  await sleep(900);
  const t1 = Array.from(document.querySelectorAll('.toast')).map(t => (t.innerText || '').trim() + (t.className.includes('err') ? '〔红〕' : '〔常〕'));

  // 二、设置页那几个运行时字段的占位说明
  const snav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('设置'));
  if (snav) snav.click();
  await sleep(800);
  const ids = ['setImageLocalRuntime', 'setMusicLocalRuntime', 'setMusicPython', 'setAsrAlignModel', 'setAsrVadModel'];
  const ph = {};
  for (const id of ids) {
    const el = document.getElementById(id);
    ph[id] = el ? (el.placeholder || '(空)') : '(控件不存在)';
  }
  return { 空编辑器提示: t1, 占位说明: ph };
})()
