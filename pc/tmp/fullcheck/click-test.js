(() => {
  const tab = [...document.querySelectorAll('.view-tab')].find(e => (e.innerText || '').trim() === '设置');
  if (tab) tab.click();
  const btn = document.getElementById('btnRenderFetchTest');
  if (!btn) return '找不到抓一页试试按钮';
  const out = document.getElementById('renderFetchOut');
  if (out) out.textContent = '（按钮已点，正在抓）';
  btn.click();
  return '已点抓一页试试，当前设置页可见=' + !!(tab && tab.classList.contains('on'));
})()
