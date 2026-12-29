(async () => {
  const sleep = ms => new Promise(r=>setTimeout(r,ms));
  const read = () => {
    const msgs = [...document.querySelectorAll('.msg, .message, .term-line, .log-line')];
    const tail = msgs.slice(-3).map(m => (m.innerText || '').slice(0, 400));
    const tb = document.querySelector('#terminalOut, #console, #msgList, .messages');
    return { count: msgs.length, tail, body: tb ? (tb.innerText||'').slice(-800) : '' };
  };
  let last = '';
  for (let i=0;i<40;i++){
    await sleep(3000);
    const r = read();
    const s = JSON.stringify(r);
    if (s === last && i > 3) break;
    last = s;
    if (/已翻译|translation|英文|天气/.test(r.body) && i > 6) break;
  }
  return last;
})()
