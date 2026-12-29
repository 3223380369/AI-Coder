// 问一个必须联网的中文问题，看程序能不能真的查到东西并给出来源
(async () => {
  const q = '本地大模型量化格式怎么选，对速度影响大吗？请联网查一下，回答时给出引用来源。';
  const inp = document.getElementById('input');
  inp.value = q;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('btnSend').click();
  return '已发出';
})()
