(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {};
  let items = Array.from(document.querySelectorAll('.side-session'));
  out.删除前会话数 = items.length;
  // 只删我自己造的测试会话
  const target = items.find(e => (e.innerText || '').includes('只回四个字：核验通过'));
  if (!target) return { 结果: '没找到测试会话' };
  out.将删除 = (target.innerText || '').replace(/\s+/g, ' ').slice(0, 40);
  const del = target.querySelector('.ss-del');
  if (del) del.click();
  await sleep(1200);
  out.点删后弹层 = Array.from(document.querySelectorAll('.modal-card, .confirm, .prompt')).filter(e => e.offsetParent).map(e => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 120));
  const okBtn = Array.from(document.querySelectorAll('.modal-card button, .confirm button')).find(e => /确定|删除|是/.test(e.innerText || '') && e.offsetParent);
  if (okBtn) { okBtn.click(); await sleep(1500); }
  items = Array.from(document.querySelectorAll('.side-session'));
  out.删除后会话数 = items.length;
  out.还有该条 = items.some(e => (e.innerText || '').includes('只回四个字：核验通过'));
  // 打开回收站
  const tr = Array.from(document.querySelectorAll('button')).find(e => (e.innerText || '').includes('回收站'));
  if (tr) { tr.click(); await sleep(1200); }
  out.回收站弹层 = Array.from(document.querySelectorAll('.modal-card')).filter(e => e.offsetParent).map(e => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 260));
  return out;
})()
