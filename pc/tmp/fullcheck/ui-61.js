(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const grid = document.querySelector('.model-grid');
  const card = Array.from(grid.children).find(k => (k.innerText || '').includes('Hy-MT3-1.8B'));
  if (!card) return { 结果: '没找到翻译小模型' };
  const dl = Array.from(card.querySelectorAll('button')).find(b => (b.innerText || '').trim() === '下载');
  if (!dl) return { 结果: '没有下载按钮' };
  dl.click();
  const snaps = [];
  for (let i = 0; i < 20; i++) {
    await sleep(8000);
    const t = Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => (e.innerText || '').trim()).filter(Boolean).join(' / ');
    const txt = (card.innerText || '').replace(/\s+/g, ' ');
    const progress = (txt.match(/[\d.]+ ?[MK]B\/s|[\d.]+%|下载中|校验中|已安装|失败/) || [''])[0];
    snaps.push({ 秒: (i + 1) * 8, 卡片: progress, 提示: t.slice(0, 80) });
    if (/已安装/.test(txt) || /失败/.test(txt)) break;
  }
  return snaps.slice(-6);
})()
