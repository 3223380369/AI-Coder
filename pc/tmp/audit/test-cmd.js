(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  document.getElementById('btnRunCmd').click();
  await sleep(600);
  const modal = document.getElementById('promptModal');
  const opened = modal && getComputedStyle(modal).display !== 'none';
  const box = document.getElementById('promptInput');
  box.value = 'echo 审核测试';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('promptOk').click();
  await sleep(6000);
  return JSON.stringify({
    弹窗是否弹出: !!opened,
    终端输出: (document.getElementById('console') || {}).textContent || '无'
  }, null, 1);
})()
