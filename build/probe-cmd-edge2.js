// 补测：超大输出截断、改动文件跟踪、失败命令的退出码透传。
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
  const ws = path.join(os.tmpdir(), 'aicoder-cmd2-' + Date.now());
  fs.mkdirSync(ws, { recursive: true });

  // 1 超大输出：先造一个 2MB 的文本，再整篇打印
  const big = path.join(ws, '大文本.txt');
  fs.writeFileSync(big, '这是一行用来撑大输出的测试文字。\n'.repeat(80000), 'utf8');
  let r = await sandbox.run('cmd /c type 大文本.txt', { workspace: ws, timeout: 30, settings, tool: 'run_command' });
  say('大输出截断', 'ok=' + r.ok + ' 输出长度=' + String(r.output || '').length + ' 已截断=' + r.truncated + ' 上限=' + (settings.toolOutputCap || '未设'));

  // 2 改动跟踪：跑一条会新建文件的命令，看能否报出新增
  r = await sandbox.run('cmd /c echo 内容>新建甲.txt', { workspace: ws, timeout: 15, settings, tool: 'run_command' });
  say('改动跟踪', 'ok=' + r.ok + ' 改动=' + JSON.stringify((r.changed || []).map(x => x.change + ':' + x.path)));

  // 3 退出码透传：明确失败的命令
  r = await sandbox.run('cmd /c exit 7', { workspace: ws, timeout: 15, settings, tool: 'run_command' });
  say('退出码透传', 'ok=' + r.ok + ' 退出码=' + r.code);

  // 4 输出里带错误信息时不能静默
  r = await sandbox.run('cmd /c type 不存在的文件.txt', { workspace: ws, timeout: 15, settings, tool: 'run_command' });
  say('失败有话说', 'ok=' + r.ok + ' 输出=' + JSON.stringify(String(r.output || '').slice(0, 80)));

  fs.rmSync(ws, { recursive: true, force: true });
  say('收尾', '清理完成');
  app.exit(0);
});
