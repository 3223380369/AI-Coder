(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const before = {
    光标数: document.querySelectorAll('.cursor').length,
    停止键可见: !document.querySelector('#btnStop').classList.contains('hidden'),
    状态: (document.getElementById('runStatus') || {}).textContent,
    轨迹: Array.from(document.querySelectorAll('.run-step')).map(x => (x.innerText || '').replace(/\s+/g, ' ')),
  };
  document.querySelector('#btnStop').click();
  await sleep(500);
  const after = {
    光标数: document.querySelectorAll('.cursor').length,
    停止键可见: !document.querySelector('#btnStop').classList.contains('hidden'),
    发送键可见: !document.querySelector('#btnSend').classList.contains('hidden'),
    状态: (document.getElementById('runStatus') || {}).textContent,
  };
  await sleep(4000);
  const after4s = {
    光标数: document.querySelectorAll('.cursor').length,
    状态: (document.getElementById('runStatus') || {}).textContent,
    最后气泡: (() => { const b = document.querySelectorAll('.msg.assistant .text'); return b.length ? b[b.length - 1].innerText.slice(0, 50) : ''; })(),
  };
  return { 审批弹出时: before, 点停止后半秒: after, 四秒后: after4s };
})()
