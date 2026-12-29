(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rows = [...document.querySelectorAll('.receipt-row')];
  const row = rows.find(r => /在容器里打印 curl/.test(r.innerText || ''));
  if (!row) return { 失败: '没找到那一行' };
  row.click();
  await sleep(1200);
  const det = row.querySelector('.receipt-detail');
  return { 详情: det ? det.innerText : '(详情没展开)' };
})()
