(async () => {
  const msgs = [...document.querySelectorAll('.msg, .message')];
  const last = msgs[msgs.length-1];
  return JSON.stringify((last?.innerText || '').slice(0, 700));
})()
