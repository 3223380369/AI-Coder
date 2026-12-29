(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const go = async name => {
    const t = [...document.querySelectorAll('.nav-btn')].find(e => (e.innerText || '').trim() === name);
    if (t) t.click();
    await sleep(700);
  };
  await go('代码');
  const code = document.getElementById('view-code') || document.querySelector('.view.active');
  out.代码视图 = code ? code.id : '无';
  out.代码控件 = [...code.querySelectorAll('[id]')].filter(e => ['BUTTON', 'TEXTAREA', 'INPUT', 'SELECT', 'DIV'].includes(e.tagName)).map(e => e.id).slice(0, 60);
  await go('浏览器');
  const br = document.getElementById('view-browser') || document.querySelector('.view.active');
  out.浏览器视图 = br ? br.id : '无';
  out.浏览器控件 = [...br.querySelectorAll('[id]')].map(e => e.id).slice(0, 40);
  out.浏览器标签页数 = br.querySelectorAll('.browser-tab, .tab').length;
  out.浏览器文字 = (br.innerText || '').trim().slice(0, 200);
  return JSON.stringify(out, null, 1);
})()
