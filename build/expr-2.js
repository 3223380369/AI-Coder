(async () => {
  const r = [];
  const wait = ms => new Promise(s => setTimeout(s, ms));
  const go = v => {
    const el = document.querySelector('[data-view="' + v + '"]');
    if (el) el.click();
    return !!el;
  };
  for (const v of ['code', 'browser', 'settings', 'chat']) {
    const ok = go(v);
    await wait(600);
    r.push(v + ' 视图可切换:' + ok);
  }
  go('settings');
  await wait(1000);
  const cards = [...document.querySelectorAll('[id^="card-"]')].map(e => e.id);
  r.push('设置页卡片共 ' + cards.length + ' 张');
  r.push(cards.join(','));
  r.push('环境自检卡片存在:' + !!document.querySelector('#card-envcheck'));
  r.push('一键补齐按钮存在:' + !!document.querySelector('#btnEnvRepairAll'));
  const box = document.querySelector('#envCheckBox');
  r.push('自检结果区文字长度:' + (box ? box.textContent.trim().length : -1));
  if (box) r.push('自检内容前 200 字:' + box.textContent.trim().replace(/\s+/g, ' ').slice(0, 200));
  return r.join('\n');
})()
