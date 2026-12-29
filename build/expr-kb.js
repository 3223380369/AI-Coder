(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const out = {};
  // 进设置里的知识库卡片
  const b = document.querySelector('.nav-btn[data-view="settings"]');
  if (b) b.click();
  await wait(800);
  const nav = document.querySelector('.settings-nav-btn[data-target="card-kb"]');
  if (nav) nav.click();
  await wait(500);
  out.加资料 = await window.api.invoke('kb:addText', {
    title: '探针差旅报销规定',
    text: '公司差旅报销规定：\n一、市内交通凭票报销，单次不超过八十元。\n二、高铁二等座可报销，一等座需部门经理审批。\n三、住宿标准每晚上限四百元，超标部分自理。\n',
  });
  await wait(2500);
  const hits = await window.api.invoke('kb:search', '出差住酒店一晚上最多报多少');
  out.检索命中 = (hits || []).map(h => h.doc.title + '（' + Math.round((h.score || 0) * 100) / 100 + '）');
  const miss = await window.api.invoke('kb:search', '火星殖民基地的氧气配额');
  out.跑题问题命中数 = (miss || []).length;
  // 界面列表刷新后，真实列表里能不能看到
  if (window.Knowledge && window.Knowledge.refresh) await window.Knowledge.refresh();
  const list = document.getElementById('kbList');
  out.列表里的条目 = list ? Array.from(list.querySelectorAll('.kb-item .t')).map(x => x.textContent) : [];
  // 清掉探针资料，别留脏数据
  const docs = ((await window.api.invoke('kb:list')) || {}).docs || [];
  const probe = docs.filter(d => d.title === '探针差旅报销规定');
  for (const d of probe) await window.api.invoke('kb:remove', d.id);
  if (window.Knowledge && window.Knowledge.refresh) await window.Knowledge.refresh();
  out.清理 = '已删除探针资料 ' + probe.length + ' 份';
  return out;
})()
