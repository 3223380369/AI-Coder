(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const before = { 光标: document.querySelectorAll('.cursor').length, 停止可见: !document.querySelector('#btnStop').classList.contains('hidden'), 状态: (document.getElementById('runStatus')||{}).textContent };
  document.querySelector('#btnStop').click();
  await sleep(600);
  const after = {
    光标: document.querySelectorAll('.cursor').length,
    停止可见: !document.querySelector('#btnStop').classList.contains('hidden'),
    发送可见: !document.querySelector('#btnSend').classList.contains('hidden'),
    状态: (document.getElementById('runStatus')||{}).textContent,
    最后气泡: (() => { const b = document.querySelectorAll('.msg.assistant .text'); return b.length ? b[b.length-1].innerText.slice(0,40) : ''; })(),
  };
  return { 停止前: before, 停止后: after };
})()
