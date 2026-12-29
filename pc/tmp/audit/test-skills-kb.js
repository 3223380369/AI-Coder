(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  const tab = [...document.querySelectorAll('.nav-btn')].find(e => (e.innerText || '').trim() === '设置');
  tab.click();
  await sleep(800);
  const btn = [...document.querySelectorAll('#settingsNav .settings-nav-btn')].find(e => (e.innerText || '').trim() === '技能包');
  btn.click();
  await sleep(800);
  const skillCard = document.getElementById('card-skills');
  out.技能包区文字 = (skillCard.innerText || '').trim().slice(0, 700);

  const kbBtn = [...document.querySelectorAll('#settingsNav .settings-nav-btn')].find(e => (e.innerText || '').trim() === '知识库');
  kbBtn.click();
  await sleep(600);
  const kbCard = document.getElementById('card-kb');
  out.知识库区文字 = (kbCard.innerText || '').trim().slice(0, 500);
  return JSON.stringify(out, null, 1);
})()
