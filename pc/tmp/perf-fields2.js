(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const nav = (id) => document.querySelector(`#settingsNav .settings-nav-btn[data-target="${id}"]`);
  if (nav('card-inference')) { nav('card-inference').click(); await sleep(600); }
  const card = document.querySelector('#card-inference');
  const out = { fields: [] };
  if (card) {
    out.fields = [...card.querySelectorAll('input')].map(i => ({
      id: i.id, value: i.value,
      label: (i.closest('label')?.innerText || '').replace(/\n/g,' ').slice(0, 30)
    })).filter(f => f.id);
  }
  return JSON.stringify(out);
})()
