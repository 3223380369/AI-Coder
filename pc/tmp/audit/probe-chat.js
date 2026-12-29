(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const tab = [...document.querySelectorAll('.nav-btn')].find(e => (e.innerText || '').trim() === '对话');
  if (tab) tab.click();
  await sleep(600);
  const view = document.getElementById('view-chat') || document.querySelector('.view.active');
  const fields = [...view.querySelectorAll('textarea,input,button')].map(e => ({ tag: e.tagName, id: e.id, cls: String(e.className).slice(0, 30), 文字: (e.innerText || '').trim().slice(0, 12), 占位: e.placeholder || '' }));
  return JSON.stringify({ 视图: view ? view.id : '无', 控件: fields.slice(0, 40) }, null, 1);
})()
