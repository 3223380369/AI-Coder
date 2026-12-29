(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('代码'));
  if (nav) nav.click();
  await sleep(600);
  const before = (document.querySelector('#console') || {}).textContent || '';
  const runJs = document.querySelector('#btnRunJs');
  runJs.click();
  await sleep(1200);
  const toasts = Array.from(document.querySelectorAll('.toast')).map(t => (t.innerText || '').trim() + (t.className.includes('err') ? '[红]' : '[常]'));
  const after = (document.querySelector('#console') || {}).textContent || '';
  const editorName = (document.querySelector('#editorName') || {}).textContent || '';
  return { 编辑器当前文件: editorName, 点之前终端: before.slice(0, 120), 点之后终端: after.slice(0, 120), 弹出提示: toasts };
})()
