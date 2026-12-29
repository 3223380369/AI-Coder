(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const snav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('设置'));
  if (snav) snav.click();
  await sleep(700);
  const btns = Array.from(document.querySelectorAll('button')).filter(b => (b.innerText || '').trim() === '加载模型' && b.offsetParent !== null);
  if (!btns.length) return { 结果: '没找到加载模型按钮' };
  btns[0].click();
  for (let i = 0; i < 40; i++) {
    await sleep(2000);
    const st = (document.getElementById('statusModel') || {}).textContent || '';
    if (st && st.includes('已加载')) return { 结果: '已加载', 用时秒: (i + 1) * 2, 状态: st, 端口: (document.getElementById('statusPort') || {}).textContent };
  }
  return { 结果: '等了 80 秒还没好', 状态: (document.getElementById('statusModel') || {}).textContent };
})()
