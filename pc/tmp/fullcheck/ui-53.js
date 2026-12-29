(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const g = document.querySelector('.settings-nav-btn[data-target="card-remote"]');
  if (g) { g.click(); await sleep(1200); }
  const card = document.getElementById('card-remote');
  return {
    可见: !!card,
    文本: card ? card.innerText.replace(/\s+/g, ' ').slice(0, 500) : '',
    输入框: card ? Array.from(card.querySelectorAll('input, textarea, select')).map(e => ({ 占位: e.placeholder || '', 类型: e.type || e.tagName, 值: (e.value || '').slice(0, 40) })) : [],
    按钮: card ? Array.from(card.querySelectorAll('button')).map(e => (e.innerText || '').trim()).filter(Boolean) : []
  };
})()
