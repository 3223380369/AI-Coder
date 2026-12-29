(async () => {
  const g = (id) => (document.getElementById(id) || {}).textContent || '';
  const b = document.querySelectorAll('.msg.assistant .text');
  const last = b.length ? b[b.length - 1].innerText : '';
  return {
    状态: g('runStatus'),
    光标: document.querySelectorAll('.cursor').length,
    轨迹: Array.from(document.querySelectorAll('.run-step')).map(x => (x.innerText || '').replace(/\s+/g, ' ')).slice(-6),
    正文长度: last.length,
    正文开头: last.slice(0, 200),
  };
})()
