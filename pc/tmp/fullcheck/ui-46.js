(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const snaps = [];
  for (let i = 0; i < 6; i++) {
    await sleep(20000);
    const last = Array.from(document.querySelectorAll('.bubble')).pop();
    const body = last && last.querySelector('.text') ? last.querySelector('.text').innerText.replace(/\s+/g, ' ').trim() : '';
    snaps.push({ 过秒: (i + 1) * 20, 字数: body.length, 生成中: last ? !!last.querySelector('.cursor') : null, 片段: body.slice(0, 120) });
    if (!last.querySelector('.cursor') && body.length > 5) break;
  }
  return snaps;
})()
