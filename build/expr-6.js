(async () => {
  const r = await window.api.invoke('receipts:recent', 4);
  const list = Array.isArray(r) ? r : (r && r.list) || [];
  const out = [];
  for (const it of list) {
    const d = await window.api.invoke('receipts:get', it.runId || it.id);
    const tools = (d && d.tools) || [];
    out.push((it.runId || it.id) + '：' + tools.map(t => t.tool + (t.ok === false ? '✗' : '✓') + ' ' + Math.round((t.ms || 0) / 1000) + 's').join(' → '));
  }
  const stop = document.querySelector('#btnStop');
  out.push('正在生成：' + (stop ? !stop.classList.contains('hidden') : '未知'));
  return out.join('\n').slice(0, 1200);
})()
