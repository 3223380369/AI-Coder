(() => {
  const btn = document.getElementById('btnLoadModel');
  if (!btn) return '找不到加载模型按钮';
  btn.click();
  return '已点加载模型';
})()
