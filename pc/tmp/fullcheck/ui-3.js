(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '设置');
  if (nav) nav.click(); await sleep(800);
  const group = (t) => Array.from(document.querySelectorAll('.settings-nav-btn')).find(e => (e.innerText || '').trim() === t);
  const btnIn = (card, t) => Array.from(card.querySelectorAll('.small-btn, button')).find(e => (e.innerText || '').trim() === t);
  const toast = () => Array.from(document.querySelectorAll('.toast, .tip, .notice, .msg')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');

  const jobs = [
    { 组: '工具', 卡: 'card-tools', 钮: '查看 MCP 审批记录', 等: 3000 },
    { 组: '工具', 卡: 'card-tools', 钮: '查看项目记忆', 等: 3000 },
    { 组: '工具', 卡: 'card-tools', 钮: '查看长任务台账', 等: 3000 },
    { 组: '工具', 卡: 'card-tools', 钮: '重新加载工具', 等: 4000 },
    { 组: '技能包', 卡: 'card-skills', 钮: '刷新', 等: 3000 },
    { 组: '技能包', 卡: 'card-skills', 钮: '看说明', 等: 3000 },
    { 组: '执行与媒体', 卡: 'card-exec', 钮: '检测本机运行时', 等: 8000 },
    { 组: '执行与媒体', 卡: 'card-exec', 钮: '一键自检', 等: 15000 },
    { 组: '执行与媒体', 卡: 'card-exec', 钮: '检测容器后端', 等: 12000 },
    { 组: '执行与媒体', 卡: 'card-exec', 钮: '检测构建工具链', 等: 15000 },
    { 组: '联网检索', 卡: 'card-search', 钮: '检测检索通道', 等: 12000 },
    { 组: '工作区', 卡: 'card-workspace', 钮: '检测路径与资源', 等: 8000 },
    { 组: '知识库', 卡: 'card-kb', 钮: '刷新', 等: 3000 }
  ];

  const out = [];
  for (const j of jobs) {
    const g = group(j.组); if (g) { g.click(); await sleep(500); }
    const card = document.getElementById(j.卡); if (!card) { out.push({ 钮: j.钮, 结果: '卡片没找到' }); continue; }
    const b = btnIn(card, j.钮);
    if (!b) { out.push({ 组: j.组, 钮: j.钮, 结果: '按钮没找到' }); continue; }
    const before = card.innerText.length;
    b.click();
    await sleep(j.等);
    const after = card.innerText.length;
    const t = toast();
    out.push({ 组: j.组, 钮: j.钮, 文字变化: after - before, 提示: t.slice(0, 160) || '（无浮层提示）' });
  }
  return out;
})()
