(async () => {
  const out = [];
  const A = window.api;
  const t = async (name, fn) => {
    const t0 = performance.now();
    try {
      const v = await fn();
      out.push({ 项目: name, 结果: '通过', 毫秒: Math.round(performance.now() - t0), 摘要: JSON.stringify(v).slice(0, 200) });
      return v;
    } catch (e) {
      out.push({ 项目: name, 结果: '失败', 毫秒: Math.round(performance.now() - t0), 摘要: String((e && e.message) || e).slice(0, 200) });
      return null;
    }
  };

  await t('面板清单', () => A.invoke('ui:panels'));
  await t('模型状态', () => A.invoke('models:status'));
  await t('模型扫描', () => A.invoke('models:scan'));
  await t('模型建议', () => A.invoke('models:advice', {}));
  const tree = await t('工作区目录树', () => A.invoke('workspace:tree', '.'));
  await t('工作区读文件', () => A.invoke('workspace:read', { rel: 'list_files.js' }));
  const w = await t('工作区写文件', () => A.invoke('workspace:write', { rel: '_体检临时/体检.txt', text: '这是一次功能体检写入的内容' }));
  await t('工作区读回', () => A.invoke('workspace:read', { rel: '_体检临时/体检.txt' }));
  await t('工作区删除', () => A.invoke('workspace:delete', { rel: '_体检临时/体检.txt' }));
  await t('执行脚本', () => A.invoke('run:js', { code: '6*7' }));
  await t('执行命令', () => A.invoke('run:command', { cmd: 'echo 体检通过' }));
  await t('会话列表', () => A.invoke('sessions:list'));
  const ns = await t('新建会话', () => A.invoke('sessions:new'));
  if (ns && ns.id) {
    await t('保存会话', () => A.invoke('sessions:save', { id: ns.id, messages: [{ role: 'user', content: '体检' }], title: '体检会话' }));
    await t('读取会话', () => A.invoke('sessions:get', ns.id));
    await t('删除会话', () => A.invoke('sessions:delete', ns.id));
  }
  await t('回收站列表', () => A.invoke('sessions:trash'));
  await t('收据列表', () => A.invoke('receipts:recent', 5));
  await t('检查点列表', () => A.invoke('checkpoints:list'));
  await t('知识库列表', () => A.invoke('kb:list'));
  const add = await t('知识库添加', () => A.invoke('kb:addText', { title: '体检条目', text: '这是一条用于功能体检的知识库内容，包含关键词 蓝鲸火箭。' }));
  await t('知识库搜索', () => A.invoke('kb:search', '蓝鲸火箭'));
  if (add && add.id) await t('知识库删除', () => A.invoke('kb:remove', add.id));
  await t('技能列表', () => A.invoke('skills:list'));
  await t('浏览器拦截统计', () => A.invoke('browser:stats'));
  await t('剪贴板读取', () => A.invoke('clipboard:read'));
  await t('本地接口状态', () => A.invoke('localapi:start'));
  await t('本地接口停止', () => A.invoke('localapi:stop'));
  await t('MCP 探测', () => A.invoke('mcp:probe'));

  const fail = out.filter((x) => x.结果 === '失败');
  return JSON.stringify({ 共: out.length, 通过: out.length - fail.length, 失败: fail.length, 明细: out }, null, 1);
})()
