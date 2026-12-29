(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const byText = (sel, t) => Array.from(document.querySelectorAll(sel)).find(e => (e.innerText || '').trim() === t);
  const out = {};

  // 关掉当前弹窗
  document.querySelectorAll('.modal-card .icon-btn').forEach(b => { if ((b.innerText || '').trim() === '✕') b.click(); });
  await sleep(400);

  // 三个开关
  const names = ['联网', '知识库', '改文件'];
  out.开关 = [];
  for (const n of names) {
    const c = byText('.chip', n);
    if (!c) { out.开关.push({ 名: n, 结果: '没找到' }); continue; }
    const before = c.classList.contains('on');
    c.click(); await sleep(250);
    const mid = c.classList.contains('on');
    c.click(); await sleep(250);
    const after = c.classList.contains('on');
    out.开关.push({ 名: n, 原本开: before, 点一次: mid, 再点一次: after });
  }

  // 检查点弹窗
  const cp = byText('.small-btn', '检查点');
  if (cp) { cp.click(); await sleep(900); }
  const modal = Array.from(document.querySelectorAll('.modal-card')).find(e => e.offsetParent !== null);
  out.检查点 = modal ? { 标题: (modal.querySelector('.modal-head, h3, .modal-title')?.innerText || '').trim().slice(0, 40), 内容前二百字: modal.innerText.replace(/\s+/g, ' ').slice(0, 200), 行数: modal.querySelectorAll('.receipt-row, .cp-row, li').length } : '没弹出';
  if (modal) { const x = Array.from(modal.querySelectorAll('.icon-btn')).find(b => (b.innerText || '').trim() === '✕'); if (x) x.click(); }
  await sleep(500);

  // 收据弹窗
  const rc = byText('.small-btn', '收据');
  if (rc) { rc.click(); await sleep(900); }
  const modal2 = Array.from(document.querySelectorAll('.modal-card')).find(e => e.offsetParent !== null);
  out.收据 = modal2 ? { 条数: modal2.querySelectorAll('.receipt-row').length, 内容前二百字: modal2.innerText.replace(/\s+/g, ' ').slice(0, 200) } : '没弹出';
  if (modal2) { const x = Array.from(modal2.querySelectorAll('.icon-btn')).find(b => (b.innerText || '').trim() === '✕'); if (x) x.click(); }

  return out;
})()
