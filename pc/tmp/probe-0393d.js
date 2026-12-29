(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const out = {};
  const btn = document.querySelector('#btnRenderFetchTest');
  if (!btn) return JSON.stringify({error:'找不到抓取按钮'});
  const navs = [...document.querySelectorAll('#settingsNav .settings-nav-btn')];
  for (const n of navs) { n.click(); await sleep(400); if (btn.offsetParent) break; }
  const inp = btn.parentElement.querySelector('input');
  if (inp) { inp.value = 'https://example.com'; inp.dispatchEvent(new Event('input',{bubbles:true})); }
  btn.click();
  const box = document.querySelector('#renderFetchOut');
  let last='';
  for (let i=0;i<100;i++){ await sleep(1500); const t=(box?.innerText||'').trim(); if(t && t===last) break; last=t; }
  out.output = (box?.innerText || '').slice(0, 2000);
  return JSON.stringify(out);
})()
