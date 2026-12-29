(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav) nav.click(); await sleep(700);
  const tas = Array.from(document.querySelectorAll('textarea'));
  const info = tas.map(t => ({ 类: t.className, 占位: t.placeholder, 值: t.value.slice(0, 40), 可见: t.offsetParent !== null }));
  return { 输入框们: info, 页面: document.body.innerText.slice(0, 200) };
})()
