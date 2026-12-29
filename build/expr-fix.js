(async () => {
  const v = () => [...document.querySelectorAll('[data-view]')].filter(x=>x.classList.contains('active')).map(x=>x.getAttribute('data-view')).join(',');
  const t = () => document.getElementById('toast').textContent;
  document.querySelector('[data-view="code"]').click();
  await new Promise(r=>setTimeout(r,700));
  const before = v();
  document.getElementById('btnAskFix').click();
  await new Promise(r=>setTimeout(r,200));
  const mid = v() + ' | 提示=' + t();
  await new Promise(r=>setTimeout(r,1500));
  const after = v() + ' | 提示=' + t() + ' | 输入框前30字=' + document.getElementById('input').value.slice(0,30);
  return '点击前视图=' + before + ' ‖ 200毫秒后=' + mid + ' ‖ 1.7秒后=' + after;
})()
