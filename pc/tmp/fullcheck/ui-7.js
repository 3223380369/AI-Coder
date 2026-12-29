(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav) nav.click(); await sleep(800);
  const ta = document.querySelector('textarea');
  if (!ta) return { 结果: '没找到输入框' };
  ta.focus();
  ta.value = '只回四个字：核验通过';
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(400);
  const send = document.querySelector('.send-btn');
  if (send) send.click();
  const t0 = Date.now();
  let last = '', stable = 0;
  while (Date.now() - t0 < 250000) {
    await sleep(3000);
    const bubbles = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item'));
    const texts = bubbles.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const tail = texts[texts.length - 1] || '';
    if (tail && tail === last) { stable += 1; if (stable >= 2 && !/生成中|思考中/.test(document.body.innerText)) break; }
    else { stable = 0; last = tail; }
    if (/停止|■/.test((document.querySelector('.stop') || {}).className || '') === false && stable >= 2 && tail) break;
  }
  const bubbles = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item'));
  const all = bubbles.map(e => (e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return {
    用时秒: Math.round((Date.now() - t0) / 1000),
    最后一条: (all[all.length - 1] || '').slice(0, 300),
    条数: all.length,
    状态栏: document.querySelector('.statusbar').innerText.replace(/\s+/g, ' ').slice(0, 100)
  };
})()
