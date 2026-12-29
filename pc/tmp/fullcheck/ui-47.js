(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const ta = document.querySelector('textarea');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, '请调用外部工具 audit_probe，参数 text 传“中文核验”，把它的返回原样贴出来。');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(500);
  const btn = Array.from(document.querySelectorAll('.send-btn')).find(e => !e.className.includes('hidden'));
  if (btn) btn.click();
  return '已发送';
})()
