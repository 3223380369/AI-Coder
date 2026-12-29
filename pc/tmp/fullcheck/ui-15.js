(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const bubbles = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item'));
  const last = bubbles[bubbles.length - 1];
  const html = last ? last.outerHTML.replace(/\s+/g, ' ').slice(0, 700) : '';
  const children = last ? Array.from(last.querySelectorAll('*')).slice(0, 12).map(e => ({ 标签: e.tagName, 类: e.className, 字: (e.innerText || '').replace(/\s+/g, ' ').slice(0, 60) })) : [];
  await sleep(9000);
  const bubbles2 = Array.from(document.querySelectorAll('.msg, .message, .bubble, .chat-item'));
  return { 最后气泡结构: html, 子元素: children, 九秒后条数: bubbles2.length, 九秒后最后一条: (bubbles2[bubbles2.length - 1] || {}).innerText ? bubbles2[bubbles2.length - 1].innerText.replace(/\s+/g, ' ').slice(0, 200) : '' };
})()
