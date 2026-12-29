// 只看正文是否还在增长、有没有停止按钮、有没有告警
(async () => {
  const bubs = [...document.querySelectorAll('#messages .msg')];
  const last = bubs[bubs.length - 1];
  const text = String((last && last.textContent) || '');
  const stopVisible = !document.getElementById('btnStop').classList.contains('hidden');
  return {
    正在生成: stopVisible,
    正文长度: text.length,
    有告警: /⚠/.test(text),
    告警内容: (text.match(/⚠[^\n]{0,120}/) || [''])[0],
    正文中段: text.slice(400, 1200)
  };
})()
