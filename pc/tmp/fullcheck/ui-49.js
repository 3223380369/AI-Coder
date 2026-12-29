(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nb = Array.from(document.querySelectorAll('button')).find(e => (e.innerText || '').includes('新建对话') && e.offsetParent);
  if (nb) { nb.click(); await sleep(2000); }
  const ta = document.querySelector('textarea');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, '请调用外部工具 audit_probe，参数 text 传“二次核验”，把返回原样贴出来。');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(600);
  const btn = Array.from(document.querySelectorAll('.send-btn')).find(e => !e.className.includes('hidden'));
  if (btn) btn.click();
  await sleep(1000);
  return { 新会话: !!nb, 已发送: !!btn };
})()
