(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nav = Array.from(document.querySelectorAll('.nav-btn')).find(e => (e.innerText || '').trim() === '对话');
  if (nav) nav.click(); await sleep(1200);
  const vis = (e) => e && e.offsetParent !== null;
  const btns = Array.from(document.querySelectorAll('button, .chip, .small-btn, .icon-btn, [role="button"]')).filter(vis)
    .map(e => ({ 文: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 12), 类: (e.className || '').toString().slice(0, 40) }))
    .filter(x => x.文);
  return {
    按钮总数: btns.length,
    按钮: btns.slice(0, 60),
    会话条数: document.querySelectorAll('.history-item, .session-item, .conv-item').length,
    会话容器类: Array.from(document.querySelectorAll('[class*="history"],[class*="session"]')).map(e => e.className.toString().slice(0, 30)).slice(0, 6)
  };
})()
