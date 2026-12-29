(() => {
  const box = document.getElementById('input');
  box.focus();
  box.value = '用一句话说明你是谁，不要超过三十个字';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('btnSend').click();
  return '已发送：' + box.value.length + ' 字';
})()
