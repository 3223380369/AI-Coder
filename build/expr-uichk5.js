(async () => {
  const toasts = [...document.querySelectorAll('.toast, .toast-box')].map(t => t.textContent.trim()).slice(-4);
  const users = document.querySelectorAll('.msg.user').length;
  const lastAssist = document.querySelectorAll('.msg.assistant');
  const html = lastAssist.length ? lastAssist[lastAssist.length - 1].innerHTML.slice(0, 300) : '';
  return JSON.stringify({ 提示: toasts, 用户消息数: users, 最后回答片段: html });
})()
