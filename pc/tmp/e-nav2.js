(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const inp = [...document.querySelectorAll('input')].find(i => /网址|搜索|http|file/.test((i.placeholder || '') + (i.value || '')));
  if (!inp) return { 失败: '找不到地址栏' };
  inp.focus();
  inp.value = 'https://www.bing.com';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(300);
  const btn = [...document.querySelectorAll('button')].find(b => (b.innerText || '').trim() === '打开');
  if (!btn) return { 失败: '找不到打开按钮', 地址栏值: inp.value };
  btn.click();
  return { 已提交: inp.value, 按钮: '打开' };
})()
