(() => {
  const card = [...document.querySelectorAll('.modal-card')].filter(e => e.offsetParent !== null)[0];
  if (!card) return { 弹窗: '没打开' };
  const t = card.innerText || '';
  const line = t.split('\n').map(s => s.trim()).filter(s => /请求[\d.]+秒/.test(s)).find(s => /85546|80[0-9]{3}|[0-9]{5}\./.test(s));
  return { 当前那条: line || '(未找到)', 现在时间: new Date().toLocaleTimeString('zh-CN') };
})()
