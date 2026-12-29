(async () => {
  document.querySelector('.nav-btn[data-view="settings"]').click();
  await new Promise(r=>setTimeout(r,800));
  document.querySelector('#btnSaveSettings').click();
  await new Promise(r=>setTimeout(r,1800));
  const s = await window.api.invoke('settings:get');
  return '直接点保存的提示=' + ((document.querySelector('#saveHint')||{}).innerText||'').trim() + '，保存后键数=' + Object.keys(s).length + '，主模型=' + (s.chatModel ? '在' : '空了');
})()
