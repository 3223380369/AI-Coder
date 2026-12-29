(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const samples = [];
  for (let i = 0; i < 30; i++) {
    await sleep(5000);
    const last = Array.from(document.querySelectorAll('.bubble')).pop();
    const text = last ? (last.querySelector('.text') || {}).innerText || '' : '';
    const cur = last ? !!last.querySelector('.cursor') : false;
    samples.push({ 秒: (i + 1) * 5, 字数: text.length, 光标: cur, 正文: text.replace(/\s+/g, ' ').slice(0, 80) });
    if (text.length > 0 && !cur) break;
  }
  return { 采样: samples.slice(-10), 状态栏: document.querySelector('.statusbar').innerText.replace(/\s+/g, ' ').slice(0, 90) };
})()
