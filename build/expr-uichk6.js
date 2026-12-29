(async () => {
  const t0 = Date.now();
  const log = [];
  while (Date.now() - t0 < 150000) {
    const rs = (document.querySelector('#runState') || {}).textContent || '';
    const list = document.querySelectorAll('.msg.assistant');
    const cur = list.length ? list[list.length - 1].textContent.trim() : '';
    log.push(Math.round((Date.now() - t0) / 1000) + '秒 ' + rs + ' 长度' + cur.length);
    if (/完成|已闭环/.test(rs)) break;
    await new Promise(r => setTimeout(r, 5000));
  }
  return log.slice(-12).join(' | ');
})()
