(async () => {
  const out = [];
  const btns = [...document.querySelectorAll('button[id],a[id],[data-view]')]
    .map(e => (e.id || ('data-view=' + e.getAttribute('data-view'))) + ':' + (e.textContent || '').trim().slice(0, 8));
  out.push('可点元素 ' + btns.length + ' 个');
  out.push(btns.slice(0, 40).join(' | '));
  out.push('输入框 ' + !!document.querySelector('#input') + ' 发送按钮 ' + !!document.querySelector('#btnSend'));
  return out.join('\n');
})()
