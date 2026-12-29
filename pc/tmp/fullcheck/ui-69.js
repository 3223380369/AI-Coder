(async () => {
  const g = (id) => (document.getElementById(id) || {}).textContent || '';
  return {
    模型状态: g('statusModel'),
    端口: g('statusPort'),
    ctx: g('statusCtx'),
    会话数: document.querySelectorAll('.side-session').length,
  };
})()
