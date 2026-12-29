(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const btn = document.querySelector('.nav-btn[data-view="settings"]');
  if (btn) btn.click();
  await wait(900);
  const nav = document.querySelector('.settings-nav-btn[data-target="card-envcheck"]');
  if (nav) nav.click();
  await wait(700);
  const box = document.getElementById('envCheckBox');
  const at = document.getElementById('envCheckAt');
  const st = document.getElementById('kbEmbedHint');
  if (box && box.scrollIntoView) box.scrollIntoView({ block: 'center' });
  await wait(500);
  return {
    环境自检框: box ? box.textContent.trim() : '（没有这个框）',
    检查时间: at ? at.textContent.trim() : '',
    知识库提示: st ? st.textContent.trim() : '（知识库页还没打开）',
  };
})()
