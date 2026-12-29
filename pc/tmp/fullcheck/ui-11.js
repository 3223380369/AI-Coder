(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const t0 = Date.now();
  let snaps = [];
  for (let i = 0; i < 40; i++) {
    await sleep(5000);
    const all = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item')).map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const tail = all[all.length - 1] || '';
    snaps.push({ 秒: Math.round((Date.now() - t0) / 1000), 尾条长度: tail.length, 片段: tail.slice(0, 120) });
    if (tail.length > 20 && /核验通过/.test(tail) && !/思考过程/.test(tail)) break;
    if (i > 6 && snaps.length > 6 && snaps[snaps.length - 1].尾条长度 === snaps[snaps.length - 2].尾条长度 && tail.length > 0) break;
  }
  return { 采样: snaps.slice(-8), 状态栏: document.querySelector('.statusbar').innerText.replace(/\s+/g, ' ').slice(0, 90) };
})()
