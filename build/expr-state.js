(() => {
  const g = id => { const e = document.getElementById(id); return e ? (e.textContent||'').replace(/\s+/g,' ').slice(0,60) : '(无此元素)'; };
  return '模型标记=' + g('modelPillText') + ' | 状态=' + g('statusModel') + ' | 提示条=' + g('toast') + ' | 当前视图=' + [...document.querySelectorAll('[data-view]')].filter(x=>x.classList.contains('active')).map(x=>x.getAttribute('data-view')).join(',');
})()
