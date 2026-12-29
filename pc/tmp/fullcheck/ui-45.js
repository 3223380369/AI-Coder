(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const stop = Array.from(document.querySelectorAll('.send-btn.stop')).find(e => !e.className.includes('hidden'));
  if (stop) stop.click();
  await sleep(2500);
  const last = Array.from(document.querySelectorAll('.bubble')).pop();
  const body = last && last.querySelector('.text') ? last.querySelector('.text').innerText.replace(/\s+/g, ' ').trim() : '';
  return { 停止后字数: body.length, 片段: body.slice(0, 120), 仍生成中: last ? !!last.querySelector('.cursor') : null };
})()
