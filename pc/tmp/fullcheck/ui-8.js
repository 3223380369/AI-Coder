(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  let last = '';
  for (let i = 0; i < 30; i++) {
    await sleep(3000);
    const bubbles = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item'));
    const all = bubbles.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const tail = all[all.length - 1] || '';
    if (tail === last && !/生成中|思考中|正在/.test(tail)) break;
    last = tail;
  }
  const bubbles = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item'));
  const all = bubbles.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { 总条数: all.length, 最后一条全文: (all[all.length - 1] || '').slice(0, 900), 思考过程那条: (all[all.length - 2] || '').slice(0, 200) };
})()
