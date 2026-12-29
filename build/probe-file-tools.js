// 文件类工具的边界实测：移动、覆盖、查信息、按名找、按内容搜、文档提取。
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');

app.commandLine.appendSwitch('disable-gpu');
const say = (a, b) => console.log('【' + a + '】' + b);

function load(n) { return require(P + 'tools/' + n); }

app.whenReady().then(async () => {
  store.init(app);
  const settings = store.getSettings();
  const ws = path.join(os.tmpdir(), 'aicoder-files-' + Date.now());
  fs.mkdirSync(path.join(ws, '子目录'), { recursive: true });
  fs.writeFileSync(path.join(ws, '甲.txt'), '苹果\n香蕉\n橘子', 'utf8');
  fs.writeFileSync(path.join(ws, '乙.txt'), '已有的内容', 'utf8');
  const ctx = { workspace: ws, settings, flags: {} };

  // 1 移动到已存在的目标：必须拒绝，不能悄悄覆盖
  let r = await load('move_file').run({ from: '甲.txt', to: '乙.txt' }, ctx);
  say('移动撞名', 'ok=' + r.ok + ' 说明=' + String(r.output || r.error || '').slice(0, 70) + ' 乙内容=' + JSON.stringify(fs.readFileSync(path.join(ws, '乙.txt'), 'utf8')));

  // 2 正常移动
  r = await load('move_file').run({ from: '甲.txt', to: '子目录/甲.txt' }, ctx);
  say('正常移动', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 50) + ' 原位置还在？' + fs.existsSync(path.join(ws, '甲.txt')));

  // 3 越界移动
  r = await load('move_file').run({ from: '子目录/甲.txt', to: '../跑出去.txt' }, ctx);
  say('越界移动', 'ok=' + r.ok + ' 说明=' + String(r.output || r.error || '').slice(0, 60));

  // 4 查文件信息：存在与不存在
  r = await load('file_info').run({ path: '乙.txt' }, ctx);
  say('文件信息', 'ok=' + r.ok + ' 输出前 60 字=' + JSON.stringify(String(r.output || '').slice(0, 60)));
  r = await load('file_info').run({ path: '没有这个.txt' }, ctx);
  say('信息不存在', 'ok=' + r.ok + ' 说明=' + String(r.output || r.error || '').slice(0, 60));

  // 5 按名找：能命中与无命中
  r = await load('glob_files').run({ pattern: '**/*.txt' }, ctx);
  say('按名找', 'ok=' + r.ok + ' 命中数说明=' + JSON.stringify(String(r.output || '').slice(0, 80)));
  r = await load('glob_files').run({ pattern: '**/*.不存在的后缀' }, ctx);
  say('按名找空', 'ok=' + r.ok + ' 输出=' + JSON.stringify(String(r.output || '').slice(0, 60)));

  // 6 按内容搜：能命中与无命中
  r = await load('grep_files').run({ pattern: '香蕉' }, ctx);
  say('按内容搜', 'ok=' + r.ok + ' 输出=' + JSON.stringify(String(r.output || '').slice(0, 80)));
  r = await load('grep_files').run({ pattern: '绝对搜不到的字符串xyz' }, ctx);
  say('按内容搜空', 'ok=' + r.ok + ' 输出=' + JSON.stringify(String(r.output || '').slice(0, 60)));

  fs.rmSync(ws, { recursive: true, force: true });
  say('收尾', '清理完成');
  app.exit(0);
});
