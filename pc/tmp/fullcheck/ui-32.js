(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {};
  // 轨迹面板
  const tr = Array.from(document.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '轨迹' && e.offsetParent);
  if (tr) { tr.click(); await sleep(1200); }
  out.轨迹面板 = Array.from(document.querySelectorAll('.trace, .trace-panel, .modal-card')).filter(e => e.offsetParent).map(e => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 200));
  if (tr) { tr.click(); await sleep(800); }
  out.轨迹面板关闭后 = Array.from(document.querySelectorAll('.modal-card')).filter(e => e.offsetParent).length;

  // 切到代码区，点运行 JS
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '代码');
  if (nav) { nav.click(); await sleep(1200); }
  const runJs = Array.from(document.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '运行 JS' && e.offsetParent);
  out.有运行JS按钮 = !!runJs;
  if (runJs) {
    runJs.click(); await sleep(1200);
    const inp = Array.from(document.querySelectorAll('input')).filter(e => e.offsetParent && !e.className.includes('ime'));
    out.点运行JS后输入框 = inp.map(e => e.className + '|' + (e.placeholder || ''));
    if (inp.length) {
      const box = inp[inp.length - 1];
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(box, '1+1');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(300);
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      await sleep(4000);
    }
  }
  const outEl = document.querySelector('.console-out, .output, .term, pre');
  out.运行JS输出 = outEl ? outEl.innerText.replace(/\s+/g, ' ').slice(-260) : '（无输出区）';
  return out;
})()
