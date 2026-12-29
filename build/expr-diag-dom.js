// 摸清消息区真实结构，别用猜的选择器
(async () => {
  const msgs = document.getElementById('messages');
  const all = msgs ? [...msgs.children].map(x => x.className + '|' + String(x.textContent || '').slice(0, 60)) : ['没有 messages 容器'];
  const bodies = document.querySelectorAll('.bub, .body, .msg');
  return {
    消息区子节点: all.slice(-6),
    总子节点数: msgs ? msgs.children.length : -1,
    bub数: document.querySelectorAll('.bub').length,
    msg数: document.querySelectorAll('.msg').length,
    body数: document.querySelectorAll('.body').length,
    页面尾文字: String(document.getElementById('messages') ? document.getElementById('messages').textContent : '').slice(-400),
  };
})()
