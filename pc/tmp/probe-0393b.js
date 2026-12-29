(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  // 切到设置视图
  const setNav = [...document.querySelectorAll('[data-view], .nav-btn, button')].find(b => (b.dataset.view === 'settings') || /设置/.test(b.textContent) && b.offsetParent);
  if (setNav) setNav.click();
  await sleep(600);
  const out = {};
  const go = async (id) => {
    const b = document.querySelector(`#settingsNav .settings-nav-btn[data-target="${id}"]`);
    if (b) { b.click(); await sleep(500); }
    return !!b;
  };
  // 工作区卡片
  await go('card-workspace');
  out.workspaceCard = (document.querySelector('#card-workspace')?.innerText || '').slice(0, 900);
  // 工具卡片
  await go('card-tools');
  const toolsTxt = document.querySelector('#card-tools')?.innerText || '';
  out.toolsCardHead = toolsTxt.slice(0, 700);
  out.mcpMentions = (toolsTxt.match(/mock/g) || []).length;
  // 技能包卡片
  await go('card-skills');
  out.skillsCard = (document.querySelector('#card-skills')?.innerText || '').slice(0, 700);
  return JSON.stringify(out);
})()
