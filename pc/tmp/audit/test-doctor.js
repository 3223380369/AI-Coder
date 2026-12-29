(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const nav = [...document.querySelectorAll('#settingsNav .settings-nav-btn')].find(e => (e.innerText || '').trim() === '执行与媒体');
  nav.click();
  await sleep(600);
  const out = {};
  const btn = document.getElementById('btnSandboxDoctor');
  btn.click();
  for (let i = 0; i < 20; i++) {
    await sleep(1500);
    const pre = document.getElementById('sandboxDoctorOut');
    if (pre && !pre.classList.contains('hidden') && (pre.innerText || '').trim().length > 20) break;
  }
  out.运行时检测 = (document.getElementById('sandboxDoctorOut').innerText || '').trim().slice(0, 800);

  const btn2 = document.getElementById('btnToolchainDoctor');
  btn2.click();
  for (let i = 0; i < 12; i++) {
    await sleep(1500);
    const pre = document.getElementById('toolchainDoctorOut');
    if (pre && !pre.classList.contains('hidden') && (pre.innerText || '').trim().length > 20) break;
  }
  out.构建工具链 = (document.getElementById('toolchainDoctorOut').innerText || '').trim().slice(0, 600);
  return JSON.stringify(out, null, 1);
})()
