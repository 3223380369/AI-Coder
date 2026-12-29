(async () => {
  const s = await window.api.invoke('settings:get');
  document.querySelector('.nav-btn[data-view="settings"]').click();
  await new Promise(r=>setTimeout(r,600));
  const inputs = document.querySelectorAll('input,select').length;
  return '键数=' + Object.keys(s).length + '，主模型=' + (s.model || '空') + '，条数=' + s.kbTopN + '，搜索源=' + s.searchEngine + '，设置页控件数=' + inputs;
})()
