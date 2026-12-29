(async () => {
  const card = document.getElementById('card-library');
  const items = Array.from(card.children);
  const info = [];
  for (const it of items.slice(0, 6)) {
    info.push({ 类: (it.className || '').toString(), 文本: (it.innerText || '').replace(/\s+/g, ' ').slice(0, 60), 按钮: Array.from(it.querySelectorAll('button')).map(b => (b.innerText || '').trim()).filter(Boolean) });
  }
  return info;
})()
