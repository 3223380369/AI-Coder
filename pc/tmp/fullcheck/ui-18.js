(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '代码');
  if (nav) nav.click(); await sleep(1500);
  const ws = document.querySelector('.statusbar').innerText.replace(/\s+/g, ' ');
  const inputs = Array.from(document.querySelectorAll('input, textarea')).filter(e => e.offsetParent !== null).map(e => ({ 占位: e.placeholder || '', 值: (e.value || '').slice(0, 60), 类: e.className }));
  const files = Array.from(document.querySelectorAll('.file-tree *, .tree *, .file-item')).map(e => (e.innerText || '').trim()).filter(x => x && x.length < 40).slice(0, 25);
  const btns = Array.from(document.querySelectorAll('button, .small-btn')).filter(e => e.offsetParent !== null).map(e => (e.innerText || '').trim()).filter(Boolean).slice(0, 30);
  return { 状态栏: ws.slice(0, 120), 可见输入框: inputs.slice(0, 6), 文件树: files, 可见按钮: btns };
})()
