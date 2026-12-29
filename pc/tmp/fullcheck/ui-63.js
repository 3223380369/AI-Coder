(async () => {
  const r = await api.invoke('run:command', { cmd: 'echo 中文核验-终端', cwd: 'D:\\codeagent\\pc\\tmp\\fullcheck' });
  const keys = Object.keys(r || {});
  return { 返回字段: keys, 内容: JSON.stringify(r).slice(0, 500) };
})()
