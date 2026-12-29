(async () => {
  document.querySelector('#btnSideNew').click();
  await new Promise(r => setTimeout(r, 1200));
  const inp = document.querySelector('#input');
  inp.value = '先简单想一下，再回答：二加二等于几';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#btnSend').click();
  const t0 = Date.now();
  let last = '', stable = 0;
  while (Date.now() - t0 < 300000) {
    await new Promise(r => setTimeout(r, 3000));
    const list = document.querySelectorAll('.msg.assistant');
    const cur = list.length ? list[list.length - 1].querySelector('.text') ? list[list.length - 1].querySelector('.text').textContent.trim() : '' : '';
    if (cur.length > 1 && cur === last) { stable++; if (stable >= 3) break; } else stable = 0;
    last = cur;
  }
  const ctx = document.querySelector('#statusCtx');
  return JSON.stringify({
    用时秒: Math.round((Date.now() - t0) / 1000),
    思考块数量: document.querySelectorAll('.thinking-box').length,
    上下文状态: ctx ? ctx.textContent.trim() : '',
    变色提醒: ctx ? ctx.classList.contains('ctx-warn') : null,
    回答: last.slice(0, 80)
  });
})()
