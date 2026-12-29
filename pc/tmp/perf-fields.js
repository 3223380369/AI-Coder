(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const out = {};
  const nav = (id) => document.querySelector(`#settingsNav .settings-nav-btn[data-target="${id}"]`);
  if (nav('card-params')) { nav('card-params').click(); await sleep(600); }
  const card = document.querySelector('#card-params');
  out.cardExists = !!card;
  out.fields = card ? [...card.querySelectorAll('input')].map(i => ({
    id: i.id, type: i.type, value: i.value,
    label: (i.closest('label')?.innerText || '').split('\n')[0].slice(0, 24)
  })).filter(f => f.id) : [];
  return JSON.stringify(out);
})()
