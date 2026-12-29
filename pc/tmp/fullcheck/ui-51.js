(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) { nav.click(); await sleep(1200); }
  const g = document.querySelector('.settings-nav-btn[data-target="card-library"]');
  if (g) { g.click(); await sleep(1500); }
  const card = document.getElementById('card-library');
  const btns = card ? Array.from(card.querySelectorAll('button')).map(e => (e.innerText || '').trim()).filter(Boolean) : [];
  const inputs = card ? Array.from(card.querySelectorAll('input')).map(e => ({ 占位: e.placeholder || '', 值: e.value || '' })) : [];
  return {
    分组可见: !!card,
    按钮: btns,
    输入框: inputs,
    卡片文本片段: card ? card.innerText.replace(/\s+/g, ' ').slice(0, 700) : ''
  };
})()
