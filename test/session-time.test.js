'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../core/store');

const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aicoder-session-time-'));
  try {
    store.init({ getPath: () => tmp });
    const messages = [{ role: 'user', text: '旧会话' }];
    const first = store.saveSession('s1', messages, '旧会话');
    const ts1 = first.entry.ts;
    assert(ts1 > 0, '新会话必须有时间');
    assert.strictEqual(first.entry.createdAt, ts1, '新会话创建时间应等于首次保存时间');

    await wait(20);

    // 打开会话只读，不能改索引时间。
    store.getSession('s1');
    store.listSessions();
    const listed = store.listSessions().items[0];
    assert.strictEqual(listed.ts, ts1, '打开会话不能改动时间');
    assert.strictEqual(listed.createdAt, ts1, '打开会话不能改动创建时间');

    // 原样重复保存也不能把旧会话顶到最新。
    store.saveSession('s1', messages, '旧会话');
    const same = store.listSessions().items[0];
    assert.strictEqual(same.ts, ts1, '内容未变时保存不能更新时间');
    assert.strictEqual(same.updatedAt, ts1, '内容未变时保存不能更新最近时间');

    await wait(20);

    // 真正新增消息才更新“最近”，创建时间保持不变。
    const changed = store.saveSession('s1', messages.concat([{ role: 'assistant', text: '新回答' }]), '旧会话');
    assert(changed.entry.ts > ts1, '内容变化后应更新最近时间');
    assert.strictEqual(changed.entry.createdAt, ts1, '创建时间必须保持不变');
    assert.strictEqual(changed.entry.updatedAt, changed.entry.ts, '最近时间应等于本次更新时间');

    // 每条消息自己的时间必须原样落盘，不能只保存会话级时间。
    const withTs = [{ role: 'user', text: '带时间', ts: 1700000000000 }];
    store.saveSession('s2', withTs, '带时间');
    assert.strictEqual(store.getSession('s2')[0].ts, 1700000000000, '消息时间必须随会话保存');

    console.log('session time checks passed: 打开/重复保存不改时间，只有内容变化才更新最近时间；消息时间原样保存');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch(err => {
  console.error(err.message);
  process.exit(1);
});
