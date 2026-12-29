(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const card = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null)[0];
  if (!card) return { 失败: '弹窗不在' };
  const inp = card.querySelector('input, textarea');
  if (!inp) return { 失败: '没有输入框' };
  inp.focus();
  inp.value = 'echo AI码匠前台验收-2026-12-22 && node -v';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(300);
  const ok = [...card.querySelectorAll('button')].find(b => /确定|运行|执行/.test((b.innerText || '').trim()));
  if (!ok) return { 失败: '没有确定按钮', 按钮: [...card.querySelectorAll('button')].map(b => (b.innerText || '').trim()) };
  ok.click();
  return { 已提交: inp.value };
})()
