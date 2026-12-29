(async () => {
  const t0 = Date.now();
  let r;
  try { r = await window.api.invoke('chat:send', { id: 'probe' + Date.now(), text: '只回答两个字：收到' }); }
  catch (e) { return '出错：' + String(e).slice(0, 120); }
  return '用时' + Math.round((Date.now() - t0) / 1000) + '秒，返回：' + String((r && (r.text || r.error)) || '').slice(0, 120);
})()
