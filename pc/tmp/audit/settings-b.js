(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const txt = el => (el ? (el.innerText || el.textContent || '').trim() : '');
  const navs = [...document.querySelectorAll('#settingsNav .settings-nav-btn')];
  const rows = [];
  for (let i = 6; i < navs.length; i++) {
    navs[i].click();
    await sleep(350);
    const card = document.getElementById(navs[i].dataset.target);
    rows.push('【' + txt(navs[i]) + '】卡片=' + (card ? '有' : '缺'));
    if (!card) continue;
    const fields = [...card.querySelectorAll('input,select,textarea')];
    rows.push('  控件数=' + fields.length + ' 按钮数=' + card.querySelectorAll('button').length);
    fields.forEach(f => {
      const v = f.type === 'checkbox' ? (f.checked ? '开' : '关') : String(f.value || '').slice(0, 46);
      rows.push('  ' + (f.id || '(无ID)') + ' | ' + (f.type || f.tagName) + ' | 值=' + v + (f.placeholder ? ' | 提示=' + f.placeholder.slice(0, 24) : ''));
    });
    const btns = [...card.querySelectorAll('button')].map(b => (b.innerText || '').trim().slice(0, 14)).filter(Boolean);
    if (btns.length) rows.push('  按钮：' + btns.join('｜'));
  }
  return rows.join('\n');
})()
