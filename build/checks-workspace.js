(async () => {
  const out = [];
  const A = window.api;
  const t = async (name, fn) => {
    try { const v = await fn(); out.push({ 项目: name, 摘要: JSON.stringify(v).slice(0, 220) }); return v; }
    catch (e) { out.push({ 项目: name, 摘要: '抛错 ' + String((e && e.message) || e).slice(0, 160) }); return null; }
  };
  await t('读文件(字符串参数)', () => A.invoke('workspace:read', 'list_files.js'));
  await t('写文件', () => A.invoke('workspace:write', { rel: '_体检临时/再次.txt', text: '第二遍体检' }));
  await t('读回', () => A.invoke('workspace:read', '_体检临时/再次.txt'));
  await t('列子目录', () => A.invoke('workspace:tree', '_体检临时'));
  await t('删文件(字符串参数)', () => A.invoke('workspace:delete', '_体检临时/再次.txt'));
  await t('删后列目录', () => A.invoke('workspace:tree', '_体检临时'));
  await t('跑脚本带输出', () => A.invoke('run:js', { code: 'console.log(6*7)' }));
  await t('跑脚本返回字符串', () => A.invoke('run:js', { code: 'process.stdout.write(String(6*7))' }));
  await t('跑命令失败用例', () => A.invoke('run:command', { cmd: 'exit 3' }));
  return JSON.stringify(out, null, 1);
})()
