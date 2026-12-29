(async () => {
  const msgs = [...document.querySelectorAll('.msg, .message')];
  const last = msgs[msgs.length-1];
  return JSON.stringify({ len: msgs.length, text: (last?.innerText || '').slice(0, 800) });
})()
