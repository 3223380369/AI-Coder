(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const btn = Array.from(document.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '加载模型' && e.offsetParent);
  if (!btn) return { 结果: '没找到加载模型按钮' };
  btn.click();
  const snaps = [];
  for (let i = 0; i < 12; i++) {
    await sleep(5000);
    const sb = (document.querySelector('.statusbar') || {}).innerText || '';
    const s = sb.replace(/\s+/g, ' ');
    snaps.push({ 秒: (i + 1) * 5, 状态: s.slice(0, 60) });
    if (/已加载/.test(s)) break;
    if (/失败|错误/.test(s)) break;
  }
  return { 点击: '已点', 过程: snaps };
})()
