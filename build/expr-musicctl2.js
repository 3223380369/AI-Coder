(async () => {
  const set = (id, v) => { const e = document.querySelector(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
  set('#setMusicGenLoadTimeout', '900');
  await new Promise(r => setTimeout(r, 300));
  const hint1 = (document.querySelector('#saveHint') || {}).innerText || '';
  document.querySelector('#btnSaveSettings').click();
  await new Promise(r => setTimeout(r, 1500));
  const hint2 = (document.querySelector('#saveHint') || {}).innerText || '';
  const s = await window.api.invoke('settings:get');
  return '保存前提示=' + hint1.trim() + ' | 保存后提示=' + hint2.trim() + ' | 程序内读到=' + s.musicGenLoadTimeoutSec;
})()
