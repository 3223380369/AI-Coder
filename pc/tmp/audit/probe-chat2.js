(() => {
  const view = document.getElementById('view-chat');
  const withId = [...view.querySelectorAll('textarea,input,button,select')].filter(e => e.id);
  return JSON.stringify({
    有ID控件: withId.map(e => ({ id: e.id, tag: e.tagName, 文字: (e.innerText || '').trim().slice(0, 10), 占位: (e.placeholder || '').slice(0, 20) })),
    输入框: [...view.querySelectorAll('textarea')].map(e => ({ id: e.id, 占位: e.placeholder, 可见: e.offsetParent !== null }))
  }, null, 1);
})()
