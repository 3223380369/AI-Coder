(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) nav.click(); await sleep(700);
  const g = Array.from(document.querySelectorAll('.settings-nav-btn')).find(e => (e.innerText || '').trim() === '推理参数');
  if (g) { g.click(); await sleep(700); }
  const card = document.getElementById('card-inference');
  const rows = Array.from(card.querySelectorAll('label, .row, .field, div')).filter(e => /思考|reason/i.test(e.innerText || '') && e.querySelector('input, select')).slice(0, 6);
  const detail = rows.map(r => ({
    文字: (r.innerText || '').replace(/\s+/g, ' ').slice(0, 60),
    控件: Array.from(r.querySelectorAll('input, select')).map(c => ({ 类型: c.type, 值: c.type === 'checkbox' ? c.checked : c.value, 名: c.name || '' }))
  }));
  return { 找到: detail };
})()
