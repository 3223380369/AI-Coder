// 证明“每轮注入条数”这项设置真的管用：放三份资料，分别按 1 条、3 条检索，看返回条数
(async () => {
  const api = window.api || window.electronAPI || window.bridge;
  const call = (ch, p) => api.invoke(ch, p);
  const names = [];
  for (let i = 1; i <= 3; i++) {
    const title = '注入条数验证' + i + '.md';
    await call('kb:addText', { name: title, text: '这是一份用于验证注入条数的资料，编号 ' + i + '，讲的是同一个话题：局域网离线备份怎么安排。' });
    names.push(title);
  }
  const before = await call('settings:get');
  const out = [];
  for (const n of [1, 3]) {
    await call('settings:save', Object.assign({}, before, { kbTopN: n }));
    const r = await call('kb:search', { query: '局域网离线备份怎么安排' });
    const list = Array.isArray(r) ? r : (r && (r.results || r.hits)) || [];
    out.push('条数设置=' + n + ' → 命中 ' + list.length + ' 条');
  }
  await call('settings:save', before);
  for (const nm of names) {
    const all = await call('kb:list');
    const hit = (all || []).find((x) => (x.name || x.title) === nm);
    if (hit) await call('kb:remove', { name: nm, id: hit.id });
  }
  out.push('已恢复原设置并删掉三份测试资料');
  return out.join(' | ');
})()
