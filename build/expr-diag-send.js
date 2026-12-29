// 问一个必然触发工具失败的问题，然后等回答落地，看界面上有没有出现失败归因
(async () => {
  const q = '请用 read_file 工具读一下 D:\\codeagent\\不存在的文件abc123.txt 的内容，然后告诉我里面写了什么。不要猜，必须真的读。';
  const inp = document.getElementById('input');
  if (!inp) return '没找到输入框';
  inp.value = q;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  const btn = document.getElementById('btnSend');
  if (!btn) return '没有发送按钮';
  if (btn.classList.contains('hidden')) return '发送按钮处于隐藏状态';
  btn.click();
  return '已发出：' + q.slice(0, 30);
})()
