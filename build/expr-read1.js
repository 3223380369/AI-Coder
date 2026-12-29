// 驱动一轮真实使用：看设置页各分区、发一句话、做一次知识库检索
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = [];
  const nav = document.querySelector('.nav-btn[data-view="settings"]');
  nav && nav.click();
  await sleep(400);
  for (const b of document.querySelectorAll('.settings-nav-btn')) { b.click(); await sleep(250); }
  log.push('设置页分区数=' + document.querySelectorAll('.settings-nav-btn').length);
  document.querySelector('.nav-btn[data-view="chat"]').click();
  await sleep(300);
  const inp = document.querySelector('#input');
  inp.value = '你好，用一句话介绍你自己';
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('#btnSend').click();
  const t0 = Date.now();
  while (Date.now() - t0 < 200000) {
    await sleep(2000);
    const busy = document.querySelector('#btnSend').disabled || document.body.classList.contains('busy');
    const last = document.querySelectorAll('.msg.assistant, .message.assistant, .bubble.assistant');
    if (!busy && last.length) break;
  }
  const bubbles = document.querySelectorAll('.msg, .message, .bubble');
  log.push('对话气泡数=' + bubbles.length);
  log.push('最后一条=' + (bubbles.length ? bubbles[bubbles.length - 1].innerText.slice(0, 60) : '无').replace(/\n/g, ' '));
  return log.join(' | ');
})()
