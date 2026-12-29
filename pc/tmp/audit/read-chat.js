(() => {
  const pick = ['.msg', '.message', '.bubble', '.chat-item', '[class*="msg"]'];
  let nodes = [];
  for (const s of pick) {
    const n = [...document.querySelectorAll(s)];
    if (n.length > nodes.length) nodes = n;
  }
  const last = nodes.slice(-4).map(e => ({ cls: String(e.className).slice(0, 40), 文字: (e.innerText || '').trim().slice(0, 300) }));
  return JSON.stringify({ 消息数: nodes.length, 最近几条: last }, null, 1);
})()
