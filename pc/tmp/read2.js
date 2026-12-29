(async () => {
  const msgs = [...document.querySelectorAll('.msg, .message')];
  return JSON.stringify(msgs.slice(-2).map(m => (m.innerText||'').slice(0,600)));
})()
