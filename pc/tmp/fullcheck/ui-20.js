(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const cands = Array.from(document.querySelectorAll('input')).filter(e => e.offsetParent !== null && !e.className.includes('ime'));
  if (!cands.length) return { 结果: '没有命令输入框' };
  const box = cands[cands.length - 1];
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(box, 'echo 代码区全功能核验-20261223 && node -v');
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
  await sleep(6000);
  const outEl = document.querySelector('.console-out, .output, .term, .code-out, pre');
  return {
    输出区文字: outEl ? outEl.innerText.replace(/\s+/g, ' ').slice(0, 400) : '（没找到输出区）',
    页面含核验字样: /代码区全功能核验-20261223/.test(document.body.innerText),
    页面尾部: document.body.innerText.replace(/\s+/g, ' ').slice(-300)
  };
})()
