(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const out = {};
  const btn = document.querySelector('#btnToolchainDoctor');
  if (!btn) return JSON.stringify({error:'找不到检测按钮'});
  const card = btn.closest('.card, .settings-card, section');
  out.cardId = card ? card.id : '?';
  const nav = document.querySelector(`#settingsNav .settings-nav-btn[data-target="${out.cardId}"]`);
  if (nav) { nav.click(); await sleep(600); }
  btn.click();
  const box = document.querySelector('#toolchainDoctorOut');
  let last = '';
  for (let i=0;i<40;i++){
    await sleep(1000);
    const t = (box?.innerText || '').trim();
    if (t && t === last && t.length > 50) break;
    last = t;
  }
  out.output = (box?.innerText || '').slice(0, 3000);
  return JSON.stringify(out);
})()
