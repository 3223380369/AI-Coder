'use strict';

// 项目记忆：要能记住、去重、删除、重启后还在，而且闲聊不能被当成约定记下来。
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const pm = require('../core/project-memory');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-'));
const settings = { projectMemoryDir: dir };
const ws = 'D:\\测试项目\\记忆探针';

try {
  // 1. 记一条，读回来
  const a = pm.remember(ws, settings, 'convention', '这个项目统一用中文注释');
  assert.strictEqual(a.ok, true);
  assert.strictEqual(pm.list(ws, settings).count, 1);

  // 2. 重复记同一条不产生第二条
  pm.remember(ws, settings, 'convention', '这个项目统一用中文注释');
  assert.strictEqual(pm.list(ws, settings).count, 1);

  // 3. 不同类型分开存
  pm.remember(ws, settings, 'goal', '做出离线可用的助手');
  assert.strictEqual(pm.list(ws, settings).count, 2);

  // 4. 从用户话里认约定，去掉“记住，”这种口头前缀
  const u = pm.learnFromUser(ws, settings, '记住，这个项目一律用中文回答');
  assert.strictEqual(u.saved, 1);
  const texts = pm.list(ws, settings).items.map(x => x.text);
  assert.ok(texts.includes('这个项目一律用中文回答'), '应去掉“记住，”前缀，实际：' + texts.join('｜'));

  // 5. 闲聊不记（跳过时不返回 saved，按“没记”判断）
  assert.ok(!pm.learnFromUser(ws, settings, '今天中午吃什么').saved);
  assert.ok(!pm.learnFromUser(ws, settings, '好的').saved);

  // 6. 工具顺手记文件，只有成功才记
  pm.learnFromTool(ws, settings, 'write_file', { path: '源码\\主程序.js' }, { ok: true });
  assert.ok(pm.list(ws, settings).items.some(x => x.kind === 'file' && x.text === '源码\\主程序.js'));
  const before = pm.list(ws, settings).count;
  pm.learnFromTool(ws, settings, 'write_file', { path: '不该记.js' }, { ok: false });
  assert.strictEqual(pm.list(ws, settings).count, before, '失败的工具调用不该记');

  // 7. 注入段落包含记下的内容，且带提示语
  const block = pm.block(ws, settings);
  assert.ok(block.includes('项目记忆'));
  assert.ok(block.includes('这个项目统一用中文注释'));

  // 8. 关掉记忆开关后不注入
  assert.strictEqual(pm.block(ws, settings, { projectMemoryEnabled: false }) === '' || pm.block(ws, { projectMemoryEnabled: false }), '');

  // 9. 删除单条
  const f = pm.forget(ws, settings, 'goal', '做出离线可用的助手');
  assert.strictEqual(f.ok, true);
  assert.ok(!pm.list(ws, settings).items.some(x => x.text === '做出离线可用的助手'));

  // 10. 清空
  pm.clear(ws, settings);
  assert.strictEqual(pm.list(ws, settings).count, 0);
  assert.strictEqual(pm.block(ws, settings), '', '清空后不该再注入');

  // 11. 不同工作区互不串台
  pm.remember('D:\\项目甲', settings, 'fact', '甲的事实');
  pm.remember('D:\\项目乙', settings, 'fact', '乙的事实');
  assert.strictEqual(pm.list('D:\\项目甲', settings).count, 1);
  assert.ok(pm.list('D:\\项目甲', settings).items[0].text === '甲的事实');

  console.log('项目记忆：全部通过');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
