(async () => {
  const s = await window.api.invoke('settings:get');
  const el = document.querySelector('#setMusicGenLoadTimeout');
  const nav = document.querySelector('.nav-btn[data-view="settings"]'); nav && nav.click();
  await new Promise(r => setTimeout(r, 600));
  return '重启后程序内值=' + s.musicGenLoadTimeoutSec + '，界面控件=' + (document.querySelector('#setMusicGenLoadTimeout') ? '在，显示 ' + document.querySelector('#setMusicGenLoadTimeout').value : '不在');
})()
