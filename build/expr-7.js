(() => {
  const s = document.querySelector('#btnStop');
  if (s && !s.classList.contains('hidden')) { s.click(); return '已点击停止'; }
  return '当前没有在生成';
})()
