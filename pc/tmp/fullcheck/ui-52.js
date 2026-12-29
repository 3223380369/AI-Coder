(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const card = document.getElementById('card-library');
  const out = {};
  const btnFill = Array.from(card.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '填入设置');
  if (btnFill) { btnFill.click(); await sleep(1500); }
  out.填入设置后提示 = Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => (e.innerText || '').trim()).filter(Boolean);
  const btnSame = Array.from(card.querySelectorAll('button')).find(e => (e.innerText || '').trim() === '用本机同族');
  if (btnSame) { btnSame.click(); await sleep(1500); }
  out.同族后提示 = Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => (e.innerText || '').trim()).filter(Boolean);
  out.卡片片段 = card.innerText.replace(/\s+/g, ' ').slice(0, 200);
  return out;
})()
