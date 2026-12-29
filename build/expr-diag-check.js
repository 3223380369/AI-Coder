// 看这一轮跑完没有，以及有没有出现失败归因（按真实类名：.msg，容器 #messages）
(async () => {
  const stop = document.getElementById('btnStop');
  const running = stop && !stop.classList.contains('hidden');
  const msgs = [...document.querySelectorAll('#messages .msg')];
  const last = msgs[msgs.length - 1];
  const chip = document.querySelector('.diag-chip');
  const list = document.querySelector('.diag-list');
  return {
    还在跑: running,
    消息条数: msgs.length,
    最后一条: last ? String(last.textContent || '').slice(0, 260) : '',
    归因条: chip ? chip.textContent : '',
    归因明细: list ? list.textContent : '',
    归因条数: document.querySelectorAll('.diag-chip').length,
  };
})()
