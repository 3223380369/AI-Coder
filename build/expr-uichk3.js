(async () => {
  const pill = document.querySelector('#modelPillText');
  const toasts = [...document.querySelectorAll('.toast')].map(t => t.textContent.trim()).slice(-3);
  const msgs = document.querySelectorAll('.msg').length;
  return JSON.stringify({ 模型: pill ? pill.textContent.trim() : '', 提示: toasts, 消息条数: msgs, 运行状态: (document.querySelector('#runState') || {}).textContent });
})()
