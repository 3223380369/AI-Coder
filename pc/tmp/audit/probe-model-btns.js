(() => {
  const card = document.getElementById('card-model');
  const btns = [...card.querySelectorAll('button')].map(b => ({ id: b.id, 文字: (b.innerText || '').trim().slice(0, 18) }));
  return JSON.stringify({ 按钮: btns, 说明文字: (card.innerText || '').slice(0, 400) }, null, 1);
})()
