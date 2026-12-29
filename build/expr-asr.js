(async () => {
  const api = window.api; const call = (c, p) => api.invoke(c, p);
  const t = await call('tts:speak', { text: '今天天气不错，我们下午去公园散步。' });
  if (!t || !t.ok) return '合成失败：' + JSON.stringify(t).slice(0, 120);
  const t0 = Date.now();
  const r = await call('voice:transcribe', { data: t.data, mime: 'audio/mpeg' });
  return '转写用时 ' + Math.round((Date.now() - t0) / 1000) + ' 秒，结果：' + JSON.stringify(r).slice(0, 200);
})()
