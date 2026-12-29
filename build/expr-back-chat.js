(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  document.querySelector('.nav-btn[data-view="chat"]')?.click();
  await wait(800);
  const box = document.getElementById('messages');
  if (box) box.scrollTop = box.scrollHeight;
  await wait(500);
  return '已回到对话';
})()
