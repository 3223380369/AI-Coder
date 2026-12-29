(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  await sleep(1500);
  const sb = document.querySelector('.statusbar');
  return { 状态栏: sb ? sb.innerText.replace(/\s+/g, ' ').slice(0, 200) : '没有状态栏' };
})()
