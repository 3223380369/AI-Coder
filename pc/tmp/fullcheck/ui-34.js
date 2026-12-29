(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav) { nav.click(); await sleep(1000); }
  const ta = document.querySelector('textarea');
  if (!ta) return { 结果: '没有输入框' };
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, '请用深度研究工具研究：本地小模型在手机上离线运行该选什么量化档位，给出结论和依据。');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(600);
  const btn = Array.from(document.querySelectorAll('.send-btn')).find(e => !e.className.includes('hidden'));
  if (btn) btn.click();
  await sleep(1500);
  const bubbles = Array.from(document.querySelectorAll('.bubble'));
  return {
    已发: !!btn,
    气泡数: bubbles.length,
    最后气泡: bubbles.length ? bubbles[bubbles.length - 1].innerText.replace(/\s+/g, ' ').slice(0, 120) : ''
  };
})()
