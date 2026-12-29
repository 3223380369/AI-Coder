(async () => {
  const inp = document.querySelector('#input');
  inp.value = '先用一句话思考，再回答：二加二等于几';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#btnSend').click();
  const t0 = Date.now();
  let done = false;
  while (Date.now() - t0 < 180000) {
    await new Promise(r => setTimeout(r, 2000));
    const txt = document.querySelector('#runState') ? document.querySelector('#runState').textContent : '';
    const busy = /生成中|执行中/.test(txt);
    const hasAns = document.querySelectorAll('.msg.assistant').length > 0;
    if (hasAns && !busy) { done = true; break; }
  }
  const ctx = document.querySelector('#statusCtx');
  return JSON.stringify({
    等到结束: done,
    用时秒: Math.round((Date.now() - t0) / 1000),
    思考块数量: document.querySelectorAll('.thinking-box').length,
    上下文状态: ctx ? ctx.textContent.trim() : '没找到',
    是否变色提醒: ctx ? ctx.classList.contains('ctx-warn') : null,
    最后一条回答: (document.querySelectorAll('.msg.assistant .body, .msg.assistant')[(document.querySelectorAll('.msg.assistant').length - 1)] || {}).textContent ? document.querySelectorAll('.msg.assistant')[document.querySelectorAll('.msg.assistant').length - 1].textContent.trim().slice(0, 80) : '空'
  });
})()
