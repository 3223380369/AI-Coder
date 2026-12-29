(async () => {
  const navs = [...document.querySelectorAll('#settingsNav .settings-nav-btn')].map(b => ({ text: b.textContent.trim(), target: b.dataset.target }));
  return JSON.stringify(navs);
})()
