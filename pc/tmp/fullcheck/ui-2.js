(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) nav.click();
  await sleep(900);
  const btns = Array.from(document.querySelectorAll('.settings-nav-btn'));
  const out = { 分组数: btns.length, 明细: [] };
  for (const b of btns) {
    const name = (b.innerText || '').replace(/\s+/g, ' ').trim();
    const target = b.getAttribute('data-target') || '';
    b.click();
    await sleep(450);
    const card = target ? document.getElementById(target) : null;
    const vis = card && card.offsetParent !== null;
    const titleEl = card ? card.querySelector('h2, h3, .card-title, .section-title') : null;
    out.明细.push({
      分组: name,
      目标: target,
      卡片可见: !!vis,
      卡片标题: titleEl ? titleEl.innerText.trim().slice(0, 30) : (card ? card.innerText.replace(/\s+/g, ' ').slice(0, 30) : ''),
      按钮数: card ? card.querySelectorAll('button, .small-btn').length : 0,
      输入项数: card ? card.querySelectorAll('input, select, textarea').length : 0,
      内容长度: card ? card.innerText.length : 0
    });
  }
  return out;
})()
