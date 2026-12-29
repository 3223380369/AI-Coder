(async () => {
  const out = {};
  out.title = document.title;
  const txt = document.body.innerText || '';
  const vm = txt.match(/0\.3\.\d+/g);
  out.versions = vm ? [...new Set(vm)] : [];
  out.hasSettingsNav = !!document.querySelector('#settingsNav');
  out.skillNames = [...document.querySelectorAll('.skill-name, .skill-item')].map(e=>e.innerText.trim()).slice(0,10);
  out.navBtns = [...document.querySelectorAll('#settingsNav .settings-nav-btn')].map(b=>b.textContent.trim());
  return JSON.stringify(out);
})()
