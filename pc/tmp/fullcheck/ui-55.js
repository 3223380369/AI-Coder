(async () => {
  const card = document.getElementById('card-remote');
  const hits = Array.from(card.querySelectorAll('*')).filter(e => (e.innerText || '').includes('DeepSeek'));
  return hits.slice(0, 6).map(e => ({ 标签: e.tagName, 类: (e.className || '').toString().slice(0, 40), 子元素: e.children.length, 文: (e.innerText || '').replace(/\s+/g, ' ').slice(0, 40), 有点击属性: e.hasAttribute('onclick') || e.tagName === 'BUTTON' }));
})()
