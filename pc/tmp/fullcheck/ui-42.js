(async () => {
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const modals = Array.from(document.querySelectorAll('.modal-card')).filter(e => e.offsetParent);
  const stopBtn = Array.from(document.querySelectorAll('.send-btn.stop')).filter(e => !e.className.includes('hidden'));
  const pageTail = document.body.innerText.replace(/\s+/g, ' ').slice(-320);
  return {
    有审批弹窗: modals.length,
    弹窗内容: modals.map(e => (e.innerText || '').replace(/\s+/g, ' ').slice(0, 300)),
    有停止按钮: stopBtn.length,
    页面尾部: pageTail
  };
})()
