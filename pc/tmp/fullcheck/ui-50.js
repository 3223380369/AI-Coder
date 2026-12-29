(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const out = {};
  const mic = document.querySelector('#btnMic');
  if (!mic) return { 结果: '没有录音按钮' };
  mic.click();
  await sleep(2500);
  const toast = Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => (e.innerText || '').trim()).filter(Boolean);
  out.点一次后提示 = toast;
  out.第一次按钮类 = mic.className;
  // 如果已经在录音，停掉
  await sleep(3000);
  mic.click();
  out.第二次点了停止 = true;
  const to2 = [];
  for (let i = 0; i < 8; i++) {
    await sleep(2500);
    const t = Array.from(document.querySelectorAll('.toast, [class*="toast"]')).map(e => (e.innerText || '').trim()).filter(Boolean);
    if (t.length) to2.push(t.join('/'));
  }
  out.停止后提示 = to2.slice(-3);
  out.输入框内容 = ((document.querySelector('textarea') || {}).value || '').slice(0, 120);
  out.按钮类 = mic.className;
  return out;
})()
