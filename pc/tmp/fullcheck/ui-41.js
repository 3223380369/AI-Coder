(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  await sleep(60000);
  const bubbles = Array.from(document.querySelectorAll('.bubble'));
  const last = bubbles[bubbles.length - 1];
  const text = last ? last.querySelector('.text') : null;
  const body = text ? text.innerText.replace(/\s+/g, ' ').trim() : '';
  const traceEls = Array.from(document.querySelectorAll('[class*="trace"], [class*="run"]')).filter(e => e.offsetParent);
  return {
    最后气泡字数: body.length,
    生成中: last ? !!last.querySelector('.cursor') : null,
    片段: body.slice(0, 200),
    轨迹面板: traceEls.map(e => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 400)).slice(0, 2)
  };
})()
