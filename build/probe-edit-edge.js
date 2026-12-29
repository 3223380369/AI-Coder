// 编辑与提取类工具的边界：找不到原文、多处匹配、文档格式不支持。
const app = require('electron').app;
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = 'D:/codeagent/pc/';
const store = require(P + 'core/store');

app.commandLine.appendSwitch('disable-gpu');
const say = (a, b) => console.log('【' + a + '】' + b);
const load = n => require(P + 'tools/' + n);

app.whenReady().then(async () => {
  store.init(app);
  const settings = store.getSettings();
  const ws = path.join(os.tmpdir(), 'aicoder-edit-' + Date.now());
  fs.mkdirSync(ws, { recursive: true });
  const f = path.join(ws, '甲.txt');
  fs.writeFileSync(f, '第一行\n重复\n第二行\n重复\n', 'utf8');
  const ctx = { workspace: ws, settings, flags: {} };

  // 1 找不到要替换的原文
  let r = await load('edit_file').run({ path: '甲.txt', old: '完全不存在的一段', new: 'x' }, ctx);
  say('改文件 找不到原文', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 70));

  // 2 多处匹配但不许全替换
  r = await load('edit_file').run({ path: '甲.txt', old: '重复', new: '唯一' }, ctx);
  say('改文件 多处匹配', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 70) + ' 文件是否被改=' + JSON.stringify(fs.readFileSync(f, 'utf8')));

  // 3 全替换
  r = await load('edit_file').run({ path: '甲.txt', old: '重复', new: '唯一', replace_all: true }, ctx);
  say('改文件 全替换', 'ok=' + r.ok + ' 结果=' + JSON.stringify(fs.readFileSync(f, 'utf8')));

  // 4 只预览不写盘
  r = await load('edit_file').run({ path: '甲.txt', old: '唯一', new: '改掉', dry_run: true }, ctx);
  say('改文件 只预览', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 60) + ' 文件仍是=' + JSON.stringify(fs.readFileSync(f, 'utf8')));

  // 5 文档提取：不支持的格式与不存在的文件
  r = await load('document_extract').run({ path: '甲.txt' }, ctx);
  say('提文档 纯文本', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 60));
  r = await load('document_extract').run({ path: '没有.docx' }, ctx);
  say('提文档 不存在', 'ok=' + r.ok + ' 说明=' + String(r.output || '').slice(0, 70));

  fs.rmSync(ws, { recursive: true, force: true });
  say('收尾', '清理完成');
  app.exit(0);
});
