(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const snaps = [];
  for (let i = 0; i < 8; i++) {
    await sleep(30000);
    const bubbles = Array.from(document.querySelectorAll('.bubble'));
    const last = bubbles[bubbles.length - 1];
    if (!last) { snaps.push({ 轮: i, 状态: '没有气泡' }); continue; }
    const text = last.querySelector('.text');
    const body = text ? text.innerText.replace(/\s+/g, ' ').trim() : '';
    const cursor = !!last.querySelector('.cursor');
    snaps.push({ 轮: i, 用时分: Math.round((i + 1) * 0.5 * 10) / 10, 字数: body.length, 生成中: cursor, 片段: body.slice(0, 60) });
    if (!cursor && body.length > 20) break;
  }
  return snaps;
})()
