'use strict';

// 内置 write_file 也要留下检查点：对话里让 AI 改文件后，检查点面板必须能看到这次快照。
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-cp-write-'));
const store = require('../core/store');
const checkpoints = require('../core/checkpoints');
const agent = require('../core/agent');

store.init({
  getPath: () => path.join(root, 'userdata'),
  getName: () => 'aicoder',
  isPackaged: false,
});

const ws = path.join(root, 'ws');
fs.mkdirSync(ws, { recursive: true });
fs.writeFileSync(path.join(ws, 'notes.md'), '原始内容\n', 'utf8');

checkpoints.configure(path.join(root, 'checkpoints'));

test('write_file 改文件后会生成可回滚的检查点', async () => {
  const r = await agent.execTool({ tool: 'write_file', path: 'notes.md', content: '原始内容\n新增一行\n' }, { workspace: ws, settings: {} });
  assert.ok(r && r.ok, '写入应成功');
  assert.strictEqual(fs.readFileSync(path.join(ws, 'notes.md'), 'utf8'), '原始内容\n新增一行\n');

  const items = checkpoints.list(ws, 10);
  assert.strictEqual(items.length, 1, '应记录 1 个检查点');
  assert.strictEqual(items[0].tool, 'write_file');
  assert.ok(items[0].files.includes('notes.md'), '检查点里应包含 notes.md');

  const back = checkpoints.restore(ws, items[0].id);
  assert.ok(back.ok, '回滚应成功');
  assert.strictEqual(fs.readFileSync(path.join(ws, 'notes.md'), 'utf8'), '原始内容\n');
});

test('只读工具不会凭空生成检查点', async () => {
  await agent.execTool({ tool: 'read_file', path: 'notes.md' }, { workspace: ws, settings: {} });
  const items = checkpoints.list(ws, 10);
  assert.ok(items.length <= 2, '读文件不应新增检查点');
});

test('工作区写成斜杠或反斜杠都能看到同一批检查点', () => {
  const a = checkpoints.list(ws, 10).length;
  const b = checkpoints.list(ws.replace(/\\/g, '/'), 10).length;
  assert.ok(a > 0, '应有检查点');
  assert.strictEqual(a, b, '两种写法应查到同一批快照');
});
