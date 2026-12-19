'use strict';

// 检查点：一次工具调用＝一个快照，可整体回滚；回滚前会自动再存一份，保证回滚本身可逆。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const checkpoints = require('../core/checkpoints');
const store = require('../core/store');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ckpt-'));
const ws = path.join(root, 'ws');
fs.mkdirSync(ws, { recursive: true });
checkpoints.configure(path.join(root, 'data'));

// 1. 快照 + 回滚已存在文件
store.writeFile('a.txt', 'v1', ws);
let tx = checkpoints.begin({ workspace: ws, tool: 'edit_file' });
store.writeFile('a.txt', 'v2', ws);
const m1 = checkpoints.commit();
assert.ok(tx && m1 && m1.id, '没有生成检查点');
assert.strictEqual(fs.readFileSync(path.join(ws, 'a.txt'), 'utf8'), 'v2');
assert.deepStrictEqual(m1.files.map(f => f.path), ['a.txt']);
const r1 = checkpoints.restore(ws, m1.id);
assert.ok(r1.ok, '回滚失败：' + JSON.stringify(r1.failed));
assert.strictEqual(fs.readFileSync(path.join(ws, 'a.txt'), 'utf8'), 'v1');

// 2. 回滚会删掉当次新建的文件
const tx2 = checkpoints.begin({ workspace: ws, tool: 'write_file' });
store.writeFile('new/b.txt', 'hello', ws);
const m2 = checkpoints.commit();
assert.ok(fs.existsSync(path.join(ws, 'new', 'b.txt')));
assert.deepStrictEqual(m2.files.map(f => f.path).sort(), ['new/b.txt']);
const r2 = checkpoints.restore(ws, m2.id);
assert.ok(r2.ok, '新建文件回滚失败：' + JSON.stringify(r2.failed));
assert.strictEqual(fs.existsSync(path.join(ws, 'new', 'b.txt')), false);

// 3. 目录被自动补回，快照之间互不干扰
const tx3 = checkpoints.begin({ workspace: ws, tool: 'multi_edit' });
store.writeFile('a.txt', 'v3', ws);
store.writeFile('c.txt', 'c1', ws);
const m3 = checkpoints.commit();
assert.deepStrictEqual(m3.files.map(f => f.path).sort(), ['a.txt', 'c.txt']);
const r3 = checkpoints.restore(ws, m3.id);
assert.ok(r3.ok);
assert.strictEqual(fs.readFileSync(path.join(ws, 'a.txt'), 'utf8'), 'v1');
assert.strictEqual(fs.existsSync(path.join(ws, 'c.txt')), false);

// 4. 回滚本身会留一份新快照，可再回滚回去
const list = checkpoints.list(ws);
assert.ok(list.some(x => x.tool === '回滚前快照'), '回滚没有留反向快照');

// 5. 没有写盘就不产生检查点目录
const tx4 = checkpoints.begin({ workspace: ws, tool: 'read_file' });
const m4 = checkpoints.commit();
assert.strictEqual(m4, null, '只读调用不应生成检查点');

// 6. 清理只保留最近 N 个
for (let i = 0; i < 5; i++) {
  checkpoints.begin({ workspace: ws, tool: 'edit_file' });
  store.writeFile('a.txt', 'x' + i, ws);
  checkpoints.commit();
}
const before = checkpoints.list(ws).length;
const removed = checkpoints.prune(ws, 3);
assert.ok(removed >= 1);
assert.strictEqual(checkpoints.list(ws).length, 3);
assert.ok(before > 3);

fs.rmSync(root, { recursive: true, force: true });
console.log('checkpoints PASS');
