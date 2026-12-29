(async () => {
  const api = window.api;
  const call = (ch, p) => api.invoke(ch, p);
  const out = [];
  const ids = [];
  for (let i = 1; i <= 3; i++) {
    const r = await call('kb:addText', { title: '注入条数验证' + i, text: '局域网离线备份怎么安排：第' + i + '份资料建议每周全量、每天增量，备份到另一块硬盘。' });
    if (r && r.doc) ids.push(r.doc.id);
  }
  out.push('放进三份资料 ' + ids.length + ' 份');
  const s0 = await call('settings:get');
  for (const n of [1, 3]) {
    await call('settings:save', Object.assign({}, s0, { kbTopN: n }));
    const r = await call('kb:search', '局域网离线备份怎么安排');
    const list = Array.isArray(r) ? r : (r && (r.results || r.hits)) || [];
    out.push('设置=' + n + ' → 返回 ' + list.length + ' 条');
  }
  await call('settings:save', s0);
  out.push('设置已恢复为 ' + s0.kbTopN);
  for (const id of ids) await call('kb:remove', id);
  const left = await call('kb:list');
  const items = Array.isArray(left) ? left : (left && left.docs) || [];
  out.push('清理后剩余 ' + items.length + ' 份');
  return out.join(' | ');
})()
