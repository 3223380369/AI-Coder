(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav) { nav.click(); await sleep(1500); }
  const bubbles = Array.from(document.querySelectorAll('.bubble'));
  const last = bubbles[bubbles.length - 1];
  const body = last && last.querySelector('.text') ? last.querySelector('.text').innerText.replace(/\s+/g, ' ').trim() : '';
  return {
    气泡数: bubbles.length,
    最后字数: body.length,
    生成中: last ? !!last.querySelector('.cursor') : null,
    片段: body.slice(0, 260)
  };
})()
