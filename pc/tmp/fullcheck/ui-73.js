(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('对话'));
  if (nav) nav.click();
  await sleep(600);
  const inp = document.querySelector('#input');
  const setVal = (el, v) => {
    const d = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
    d.set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  setVal(inp, '请立刻调用外部工具 mcp_call，服务器 mock，工具名 audit_probe，参数 text 传“停止复位核验”。必须真的发起工具调用，不要直接口头回答。');
  await sleep(300);
  document.querySelector('#btnSend').click();
  await sleep(1500);
  return { 已发送: true, 状态: (document.getElementById('runStatus') || {}).textContent, 光标数: document.querySelectorAll('.cursor').length };
})()
