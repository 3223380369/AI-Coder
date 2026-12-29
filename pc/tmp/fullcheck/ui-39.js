(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const ta = document.querySelector('textarea');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, '请用深度研究工具研究：本地小模型在手机上离线运行该选什么量化档位，给出结论和依据。');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(600);
  const btn = Array.from(document.querySelectorAll('.send-btn')).find(e => !e.className.includes('hidden'));
  if (btn) btn.click();
  await sleep(2000);
  const snaps = [];
  for (let i = 0; i < 18; i++) {
    await sleep(30000);
    const bubbles = Array.from(document.querySelectorAll('.bubble'));
    const last = bubbles[bubbles.length - 1];
    if (!last) continue;
    const text = last.querySelector('.text');
    const body = text ? text.innerText.replace(/\s+/g, ' ').trim() : '';
    const cursor = !!last.querySelector('.cursor');
    snaps.push({ 过秒: (i + 1) * 30, 字数: body.length, 生成中: cursor, 片段: body.slice(0, 50) });
    if (!cursor && body.length > 30) break;
  }
  return snaps.length > 6 ? snaps.slice(-4) : snaps;
})()
