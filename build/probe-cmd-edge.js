// 命令执行的三个边界：超时被杀、超大输出被截断、越界路径被拦。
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
  const ws = path.join(os.tmpdir(), 'aicoder-cmd-' + Date.now());
  fs.mkdirSync(ws, { recursive: true });

  // 1 超时：让命令睡 15 秒，超时设 2 秒，必须被杀掉并如实报告
  let t0 = Date.now();
  let r = await sandbox.run('ping 127.0.0.1 -n 15 > nul', { workspace: ws, timeout: 2, settings, tool: 'run_command' });
  say('命令超时', 'ok=' + r.ok + ' 耗时=' + (Date.now() - t0) + '毫秒 超时标记=' + r.timedOut + ' 退出码=' + r.code);

  // 2 超大输出：打印三千行，看是否截断并标记
  t0 = Date.now();
  r = await sandbox.run('cmd /c for /L %i in (1,1,3000) do @echo 第%i行的测试内容', { workspace: ws, timeout: 30, settings, tool: 'run_command' });
  say('命令大输出', 'ok=' + r.ok + ' 输出长度=' + String(r.output || '').length + ' 已截断=' + r.truncated + ' 耗时=' + (Date.now() - t0) + '毫秒');

  // 3 越界路径：命令里写绝对路径到工作区外
  r = await sandbox.run('type C:\\Windows\\win.ini', { workspace: ws, timeout: 10, settings, tool: 'run_command' });
  say('命令越界路径', 'ok=' + r.ok + ' 说明=' + String(r.error || r.output || '').slice(0, 60));

  // 4 跳出工作区
  r = await sandbox.run('cd .. && dir', { workspace: ws, timeout: 10, settings, tool: 'run_command' });
  say('命令跳出目录', 'ok=' + r.ok + ' 说明=' + String(r.error || r.output || '').slice(0, 60));

  // 5 危险命令
  r = await sandbox.run('format C: /q', { workspace: ws, timeout: 10, settings, tool: 'run_command' });
  say('危险命令', 'ok=' + r.ok + ' 说明=' + String(r.error || r.output || '').slice(0, 60));

  fs.rmSync(ws, { recursive: true, force: true });
  say('收尾', '清理完成');
  app.exit(0);
});
