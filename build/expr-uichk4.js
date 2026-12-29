(async () => {
  const inp = document.querySelector('#input');
  inp.value = '先用一句话思考，再回答：二加二等于几';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#btnSend').click();
  const t0 = Date.now();
  let last = '';
  let stable = 0;
  while (Date.now() - t0 < 240000) {
    await new Promise(r => setTimeout(r, 1500));
    const list = document.querySelectorAll('.msg.assistant');
    const cur = list.length ? list[list.length - 1].textContent.trim() : '';
    if (cur.length > 8 && cur === last) { stable++; if (stable >= 4) break; } else { stable = 0; }
    last = cur;
  }
  const ctx = document.querySelector('#statusCtx');
  const list = document.querySelectorAll('.msg.assistant');
  return JSON.stringify({
    用时秒: Math.round((Date.now() - t0) / 1000),
    思考块数量: document.querySelectorAll('.thinking-box').length,
    上下文状态: ctx ? ctx.textContent.trim() : '没找到',
    是否变色提醒: ctx ? ctx.classList.contains('ctx-warn') : null,
    回答长度: last.length,
    回答开头: last.slice(0, 100),
    消息总条数: list.length
  });
})()
