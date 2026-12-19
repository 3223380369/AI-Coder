'use strict';

const assert = require('assert');
const { registerChatIpc } = require('../main/ipc/chat');

const handlers = new Map();
const events = new Map();
const aborts = new Map();
const ctrl = { aborted: false, abort() { this.aborted = true; } };
aborts.set('turn-1', ctrl);

registerChatIpc({
  ipcMain: {
    handle: (channel, fn) => handlers.set(channel, fn),
    on: (channel, fn) => events.set(channel, fn),
  },
  store: { getSettings: () => ({}) },
  path: { join: (...parts) => parts.join('/') },
  fs: {},
  dialog: {},
  getWin: () => null,
  getChatSvc: () => null,
  startChat: async () => ({}),
  ensureChat: async () => '',
  ensureRerank: async () => '',
  growChatContext: async () => ({ ok: false }),
  chatBase: () => '',
  embedBase: () => '',
  models: {},
  agent: {},
  research: {},
  deepResearch: {},
  kb: {},
  intent: {},
  contextPlan: {},
  orchestrator: {},
  auxModel: {},
  fetchText: async () => '',
  tzFor: () => ({ zone: 'Asia/Shanghai', label: '北京时间' }),
  plainMath: text => text,
  kbRefs: () => [],
  dataDir: () => '',
  outsideWriteApproved: new Set(),
  aborts,
});

assert.ok(handlers.has('chat:send'), '应注册 chat:send');
assert.ok(events.has('chat:abort'), '应注册 chat:abort');

events.get('chat:abort')({}, 'turn-1');
assert.strictEqual(ctrl.aborted, true, '中止事件应触发对应的控制器');

(async () => {
  const bad = await handlers.get('chat:send')({}, null);
  assert.match(bad.error, /请求格式错误/, '空请求应直接拒绝');
  assert.ok(bad.id, '拒绝时也应返回请求 id');
  console.log('chat IPC checks passed');
})().catch(err => {
  console.error(err);
  process.exit(1);
});
