(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(b => (b.innerText || '').includes('对话'));
  if (nav) nav.click();
  await sleep(500);
  const inp = document.querySelector('#input');
  const d = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value');
  d.set.call(inp, '请用深度研究工具研究：2026 年消费级 12G 显存显卡跑本地大模型，应该选什么量化等级，以及各自的显存占用与质量损失如何权衡');
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(300);
  document.querySelector('#btnSend').click();
  await sleep(1200);
  return { 已发送: true, 状态: (document.getElementById('runStatus') || {}).textContent };
})()
