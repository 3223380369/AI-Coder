(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {};
  const item = Array.from(document.querySelectorAll('*')).find(e => (e.innerText || '').trim() === 'echo.js' && e.children.length === 0);
  if (item) { item.click(); await sleep(2000); }
  out.编辑器提示 = Array.from(document.querySelectorAll('.editor-hint, .hint')).map(e => (e.innerText || '').trim()).filter(Boolean).slice(0, 3);
  const runJs = Array.from(document.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '运行 JS' && e.offsetParent);
  if (runJs) { runJs.click(); await sleep(6000); }
  const outEl = document.querySelector('.console-out, .output, .term, pre');
  out.运行JS后终端 = outEl ? outEl.innerText.replace(/\s+/g, ' ').slice(-400) : '（无）';
  return out;
})()
