(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) nav.click(); await sleep(800);
  const group = (t) => Array.from(document.querySelectorAll('.settings-nav-btn')).find(e => (e.innerText || '').trim() === t);

  const selfCheck = Array.from(document.querySelectorAll('button, .small-btn')).filter(e => /自检/.test(e.innerText || '')).map(e => ({ 文字: (e.innerText || '').trim(), 所在卡片: e.closest('[id^=card-]') ? e.closest('[id^=card-]').id : '(不在卡片内)' }));

  const jobs = [
    { 组: '工具', 卡: 'card-tools', 钮: '查看项目记忆', 等: 2500 },
    { 组: '工具', 卡: 'card-tools', 钮: '查看长任务台账', 等: 2500 },
    { 组: '技能包', 卡: 'card-skills', 钮: '看说明', 等: 2500 },
    { 组: '执行与媒体', 卡: 'card-exec', 钮: '检测本机运行时', 等: 8000 },
    { 组: '执行与媒体', 卡: 'card-exec', 钮: '检测容器后端', 等: 12000 },
    { 组: '执行与媒体', 卡: 'card-exec', 钮: '检测构建工具链', 等: 15000 },
    { 组: '联网检索', 卡: 'card-search', 钮: '检测检索通道', 等: 12000 },
    { 组: '工作区', 卡: 'card-workspace', 钮: '检测路径与资源', 等: 8000 }
  ];
  const out = [];
  for (const j of jobs) {
    const g = group(j.组); if (g) { g.click(); await sleep(500); }
    const card = document.getElementById(j.卡);
    const b = card && Array.from(card.querySelectorAll('.small-btn, button')).find(e => (e.innerText || '').trim() === j.钮);
    if (!b) { out.push({ 钮: j.钮, 结果: '没找到按钮' }); continue; }
    const before = card.innerText;
    b.click(); await sleep(j.等);
    const after = card.innerText;
    out.push({ 组: j.组, 钮: j.钮, 卡片内新增文字: after.replace(before, '').replace(/\s+/g, ' ').slice(0, 300) || '（卡片内没有新增文字）' });
  }
  return { 自检类按钮: selfCheck, 明细: out };
})()
