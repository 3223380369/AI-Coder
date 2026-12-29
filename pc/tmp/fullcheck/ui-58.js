(async () => {
  const card = document.getElementById('card-library');
  const boxes = Array.from(card.querySelectorAll('div')).filter(e => (e.innerText || '').includes('Q8_0') && (e.innerText || '').includes('个文件'));
  const box = boxes.sort((a, b) => a.innerText.length - b.innerText.length)[0];
  if (!box) return { 结果: '没找到未装完的包' };
  return {
    包文本: box.innerText.replace(/\s+/g, ' ').slice(0, 180),
    按钮: Array.from(box.querySelectorAll('button')).map(e => (e.innerText || '').trim()).filter(Boolean),
    类名: (box.className || '').toString()
  };
})()
