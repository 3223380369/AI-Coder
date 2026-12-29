(async () => {
  const set = (id, v) => { const e = document.querySelector(id); if (!e) throw new Error('没找到' + id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
  set('#setMusicGenLoadTimeout', '600');
  await new Promise(r => setTimeout(r, 200));
  document.querySelector('#btnSaveSettings').click();
  await new Promise(r => setTimeout(r, 1500));
  const s = await window.api.invoke('settings:get');
  return '保存后程序内读到=' + s.musicGenLoadTimeoutSec + '，提示=' + ((document.querySelector('#saveHint')||{}).innerText||'').trim();
})()
