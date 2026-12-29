(() => {
  const msgs = [...document.querySelectorAll('.msg')];
  const out = ['消息条数 ' + msgs.length];
  msgs.slice(-4).forEach(m => {
    const role = m.className.replace('msg', '').trim() || '?';
    const b = m.querySelector('.bubble');
    out.push('[' + role + '] ' + (b ? b.textContent.trim().replace(/\s+/g, ' ').slice(0, 120) : '（无正文）'));
  });
  const stop = document.querySelector('#btnStop');
  out.push('正在生成：' + (stop ? !stop.classList.contains('hidden') : '未知'));
  return out.join('\n');
})()
