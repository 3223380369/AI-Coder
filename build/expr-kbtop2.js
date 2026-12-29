(async () => {
  const api = window.api;
  const call = (ch, p) => api.invoke(ch, p);
  const out = [];
  const raw = await call('kb:list');
  out.push('知识库清单形状=' + JSON.stringify(raw).slice(0, 120));
  const items = Array.isArray(raw) ? raw : (raw && (raw.items || raw.list)) || [];
  const s0 = await call('settings:get');
  for (const n of [1, 3]) {
    await call('settings:save', Object.assign({}, s0, { kbTopN: n }));
    const r = await call('kb:search', { query: '局域网离线备份怎么安排' });
    const list = Array.isArray(r) ? r : (r && (r.results || r.hits)) || [];
    out.push('条数设置=' + n + ' → 命中 ' + list.length + ' 条');
  }
  await call('settings:save', s0);
  out.push('已恢复原设置（' + s0.kbTopN + '）');
  for (const it of items) {
    const nm = it.name || it.title || '';
    if (/注入条数验证/.test(nm)) {
      try { await call('kb:remove', { name: nm, id: it.id || it.file }); out.push('删掉 ' + nm); } catch (e) { out.push('删除失败 ' + nm + '：' + String(e).slice(0, 80)); }
    }
  }
  const left = await call('kb:list');
  const items2 = Array.isArray(left) ? left : (left && (left.items || left.list)) || [];
  out.push('清理后剩余资料 ' + items2.length + ' 份');
  return out.join(' | ');
})()
