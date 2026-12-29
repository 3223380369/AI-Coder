(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const ta = document.querySelector('textarea');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, '请调用外部工具 audit_probe，参数 text 传“中文核验”，把它的返回原样贴出来。');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(600);
  const btn = Array.from(document.querySelectorAll('.send-btn')).find(e => !e.className.includes('hidden'));
  if (btn) btn.click();
  await sleep(2000);
  const snaps = [];
  for (let i = 0; i < 9; i++) {
    await sleep(30000);
    const bubbles = Array.from(document.querySelectorAll('.bubble'));
    const last = bubbles[bubbles.length - 1];
    if (!last) continue;
    const text = last.querySelector('.text');
    const body = text ? text.innerText.replace(/\s+/g, ' ').trim() : '';
    snaps.push({ 过秒: (i + 1) * 30, 字数: body.length, 生成中: !!last.querySelector('.cursor'), 片段: body.slice(0, 90) });
    if (!last.querySelector('.cursor') && body.length > 5) break;
  }
  return snaps.slice(-4);
})()
