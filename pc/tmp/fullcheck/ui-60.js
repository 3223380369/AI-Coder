(async () => {
  const grid = document.querySelector('.model-grid');
  const kids = Array.from(grid.children);
  const list = [];
  for (const k of kids) {
    const btn = Array.from(k.querySelectorAll('button')).map(b => (b.innerText || '').trim()).filter(Boolean);
    if (!btn.includes('下载')) continue;
    list.push({ 文本: (k.innerText || '').replace(/\s+/g, ' ').slice(0, 110), 按钮: btn });
  }
  return { 可下载数: list.length, 列表: list };
})()
