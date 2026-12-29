(() => {
  const out = {};
  out.弹窗 = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null).map(e => (e.innerText || '').slice(0, 700));
  if (!out.弹窗.length) out.面板 = [...document.querySelectorAll('*')].filter(e => e.offsetParent !== null && e.children.length === 0 && /生成|抽帧|成片|语音/.test(e.innerText || '')).map(e => (e.innerText || '').trim()).slice(0, 20);
  return out;
})()
