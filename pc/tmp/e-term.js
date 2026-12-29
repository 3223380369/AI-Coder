(() => {
  const out = {};
  out.弹窗 = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null).map(e => (e.innerText || '').slice(0, 300));
  const term = [...document.querySelectorAll('*')].filter(e => e.getBoundingClientRect().top > 560 && e.getBoundingClientRect().left > 340);
  out.终端区文本 = term.map(e => (e.innerText || '').trim()).sort((a, b) => a.length - b.length).filter(t => t.length > 5 && t.length < 1500)[0] || '(空)';
  return out;
})()
