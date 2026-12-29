(async () => {
  const api = window.api; const call = (c,p)=>api.invoke(c,p);
  const raw = await call('kb:list'); const items = Array.isArray(raw)?raw:(raw&&raw.docs)||[];
  const out = ['清单：' + items.map(x=>x.title+'/'+x.id).join('、')];
  for (const it of items) { await call('kb:remove', it.id); }
  const left = await call('kb:list'); const l2 = Array.isArray(left)?left:(left&&left.docs)||[];
  out.push('清完剩 ' + l2.length + ' 份');
  return out.join(' | ');
})()
