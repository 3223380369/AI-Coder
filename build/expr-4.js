(() => {
  const mods = [...document.querySelectorAll('[class*="modal"],[class*="dialog"],[class*="confirm"]')]
    .filter(e => e.offsetParent !== null)
    .map(e => e.className + ' → ' + (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80));
  return '当前工作区：' + (document.querySelector('#wsPath') ? document.querySelector('#wsPath').textContent : '未知') +
    '\n可见弹层 ' + mods.length + ' 个\n' + mods.join('\n');
})()
