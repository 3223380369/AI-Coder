// 工具层健壮性实测：只碰临时目录，每步立即打印，便于定位卡点。
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');
const sandbox = require(P + 'core/sandbox');

app.commandLine.appendSwitch('disable-gpu');
const say = (a, b) => console.log('【' + a + '】' + b);

app.whenReady().then(async () => {
  store.init(app);
  const settings = store.getSettings();
  const ws = path.join(os.tmpdir(), 'aicoder-robust-' + Date.now());
  fs.mkdirSync(ws, { recursive: true });
  say('准备', '临时目录 ' + ws);

  try { store.readFile('不存在.txt', ws); say('读不存在', '异常：本应报错却成功'); }
  catch (e) { say('读不存在', '明确报错 → ' + String(e.message).slice(0, 80)); }

  try { store.readFile('.', ws); say('读目录', '没有报错（需检查）'); }
  catch (e) { say('读目录', '明确报错 → ' + String(e.message).slice(0, 80)); }

  try {
    store.writeFile('甲.txt', '第一行\n第二行\n第三行', ws);
    const t = store.readFile('甲.txt', ws);
    say('写入读回', t === '第一行\n第二行\n第三行' ? '一致' : '内容不一致');
  } catch (e) { say('写入读回', '失败 → ' + e.message); }

  try { const p = store.safeJoin(ws, '../出去.txt'); say('越界路径', p ? '未拦住，返回 ' + p : '已拒绝'); }
  catch (e) { say('越界路径', '已拒绝 → ' + String(e.message).slice(0, 60)); }

  try { const r = store.deletePath('没有这个.txt', ws); say('删不存在', JSON.stringify(r)); }
  catch (e) { say('删不存在', '明确报错 → ' + String(e.message).slice(0, 80)); }

  try { const r = store.deletePath('甲.txt', ws); say('删真实文件', JSON.stringify(r) + ' 还在？' + fs.existsSync(path.join(ws, '甲.txt'))); }
  catch (e) { say('删真实文件', '失败 → ' + e.message); }

  try {
    fs.mkdirSync(path.join(ws, '子目录'), { recursive: true });
    fs.writeFileSync(path.join(ws, '子目录', '乙.txt'), 'x');
    const t = store.tree(ws, '', 2, 50);
    say('看目录', '条目 ' + (t.items || []).length + ' 个');
  } catch (e) { say('看目录', '失败 → ' + e.message); }

  let r = await sandbox.run('echo 你好', { workspace: ws, timeout: 20, settings, tool: 'run_command' });
  say('命令 echo', 'ok=' + r.ok + ' 退出码=' + r.exitCode + ' 输出=' + JSON.stringify(String(r.output || '').slice(0, 40)));

  r = await sandbox.run('cmd /c exit 3', { workspace: ws, timeout: 20, settings, tool: 'run_command' });
  say('命令 退出码3', 'ok=' + r.ok + ' 退出码=' + r.exitCode);

  r = await sandbox.run('这个命令不存在-abc', { workspace: ws, timeout: 20, settings, tool: 'run_command' });
  say('命令 不存在', 'ok=' + r.ok + ' 退出码=' + r.exitCode + ' 输出=' + JSON.stringify(String(r.output || '').slice(0, 60)));

  fs.rmSync(ws, { recursive: true, force: true });
  say('收尾', '临时目录已清理');
  app.exit(0);
});

