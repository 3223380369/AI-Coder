// 逼它真跑一条不存在的命令：必须触发「不是内部或外部命令」这种真实环境失败
(async () => {
  const q = '请立刻调用 run_command 工具，执行这条命令：zzz_not_exist_cmd --version 。必须真的调用工具并把终端原始输出贴给我，不许自己编答案。';
  const inp = document.getElementById('input');
  inp.value = q;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  document.getElementById('btnSend').click();
  return '已发出';
})()
