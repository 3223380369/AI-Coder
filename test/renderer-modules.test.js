'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const moduleDir = path.join(__dirname, '..', 'renderer', 'modules');

function loadFactory(file) {
  const window = {};
  const context = { window, console, location: { pathname: '/app/renderer/index.html' }, setTimeout };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(moduleDir, file), 'utf8'), context, { filename: file });
  return window;
}

const browserWin = loadFactory('browser.js');
assert.strictEqual(typeof browserWin.createBrowserPanel, 'function', '浏览器模块应导出工厂');
const browser = browserWin.createBrowserPanel({
  api: { invoke: async () => ({}) },
  $: () => ({}),
  getSettings: () => ({}),
});
assert.deepStrictEqual(Object.keys(browser).sort(), ['bind', 'create', 'ensure']);
for (const fn of Object.values(browser)) assert.strictEqual(typeof fn, 'function');

const knowledgeWin = loadFactory('knowledge.js');
assert.strictEqual(typeof knowledgeWin.createKnowledgePanel, 'function', '知识库模块应导出工厂');
const knowledge = knowledgeWin.createKnowledgePanel({
  api: { invoke: async () => ({ docs: [], stats: { chars: 0 } }) },
  $: () => ({ textContent: '', innerHTML: '' }),
  esc: s => String(s),
  toast: () => {},
  confirmBox: async () => true,
  askText: async () => '',
});
assert.deepStrictEqual(Object.keys(knowledge).sort(), ['bind', 'refresh']);
for (const fn of Object.values(knowledge)) assert.strictEqual(typeof fn, 'function');

const workspaceWin = loadFactory('workspace.js');
assert.strictEqual(typeof workspaceWin.createWorkspacePanel, 'function', '工作区模块应导出工厂');
const workspace = workspaceWin.createWorkspacePanel({
  state: { treeRoot: '', editorFile: '' },
  api: { invoke: async () => ({ ok: false }) },
  $: () => ({}),
  $$: () => [],
  esc: s => String(s),
  toast: () => {},
  askText: async () => '',
  confirmBox: async () => true,
  sizeText: () => '0 B',
  getEditorText: () => '',
  setEditorText: () => {},
  focusEditor: () => {},
  onAsk: () => {},
  getSettings: () => ({}),
});
assert.deepStrictEqual(Object.keys(workspace).sort(), ['bind', 'loadTree', 'openFile']);
for (const fn of Object.values(workspace)) assert.strictEqual(typeof fn, 'function');

const libraryWin = loadFactory('model-library.js');
assert.strictEqual(typeof libraryWin.createModelLibraryPanel, 'function', '模型库模块应导出工厂');
const library = libraryWin.createModelLibraryPanel({
  api: { invoke: async () => ({ ok: true, packs: [] }), on: () => {} },
  $: () => ({}),
  esc: s => String(s),
  toast: () => {},
  sizeText: () => '0 B',
  onUsePack: async () => {},
  onUseNearby: async () => {},
  onDownloaded: async () => {},
});
assert.deepStrictEqual(Object.keys(library).sort(), ['bind', 'refresh']);
for (const fn of Object.values(library)) assert.strictEqual(typeof fn, 'function');

const engineWin = loadFactory('engines.js');
assert.strictEqual(typeof engineWin.createEnginePanel, 'function', '引擎模块应导出工厂');
const engine = engineWin.createEnginePanel({
  api: { invoke: async () => ({ ok: true, engines: [], active: {} }), on: () => {} },
  $: () => ({}),
  esc: s => String(s),
  toast: () => {},
  baseName: s => String(s || '').split(/[\\/]/).pop(),
  state: { settings: {} },
  onSettingsChanged: () => {},
  onRuntimeSettings: () => {},
  refreshRoleMatrix: async () => {},
});
assert.deepStrictEqual(Object.keys(engine).sort(), ['bind', 'gpuBackend', 'isRemoteActive', 'refresh']);
for (const fn of Object.values(engine)) assert.strictEqual(typeof fn, 'function');
assert.strictEqual(engine.isRemoteActive(), false, '未读取快照前不应误判远程引擎');
assert.strictEqual(engine.gpuBackend(), 'custom', '没有活动 GPU 包时保持自定义运行时语义');

const rolesWin = loadFactory('model-roles.js');
assert.strictEqual(typeof rolesWin.createModelRolesPanel, 'function', '角色模块应导出工厂');
const roles = rolesWin.createModelRolesPanel({
  api: { invoke: async () => ({ ok: true, roles: [] }) },
  $: () => ({}),
  esc: s => String(s),
  toast: () => {},
  state: { settings: {} },
  collectSettings: () => ({}),
  onSettingsApplied: async () => {},
});
assert.deepStrictEqual(Object.keys(roles).sort(), ['applyAdvice', 'applySpecialAdvice', 'bind', 'refreshAdvice', 'refreshRoleMatrix']);
for (const fn of Object.values(roles)) assert.strictEqual(typeof fn, 'function');

const mediaWin = loadFactory('media-tools.js');
assert.strictEqual(typeof mediaWin.createMediaTools, 'function', '媒体工具模块应导出工厂');
const media = mediaWin.createMediaTools({
  api: { invoke: async () => ({ ok: true }), on: () => () => {} },
  $: () => ({ addEventListener: () => {}, style: {}, classList: { contains: () => true, add: () => {}, toggle: () => {} } }),
  state: { settings: {}, attachments: [], recorder: null },
  toast: () => {},
  confirmBox: async () => false,
  baseName: s => String(s),
  autoGrow: () => {},
});
assert.deepStrictEqual(Object.keys(media).sort(), ['bind', 'renderAttachments', 'speak']);
for (const fn of Object.values(media)) assert.strictEqual(typeof fn, 'function');

const chatWin = loadFactory('chat-render.js');assert.strictEqual(typeof chatWin.createChatRender, 'function', '消息渲染模块应导出工厂');
const chat = chatWin.createChatRender({
  $: () => ({ appendChild: () => {} }),
  esc: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  state: { messages: [], settings: {}, info: {} },
  toast: () => {},
  speak: () => {},
  retryMessage: () => {},
  scrollBottom: () => {},
});
assert.deepStrictEqual(Object.keys(chat).sort(), ['addMessage', 'attachToolDetail', 'cleanForDisplay', 'ensureToolChip', 'inline', 'md', 'mdTable', 'renderKbSources', 'renderToolMedia', 'renderTrajectory']);
for (const fn of Object.values(chat)) assert.strictEqual(typeof fn, 'function');
assert.ok(chat.md('<script>alert(1)</script>').includes('&lt;script&gt;'), '模型输出必须转义 HTML');
assert.ok(!chat.md('[x](javascript:alert(1))').includes('<a href="javascript'), '只允许 http/https 链接');
assert.ok(chat.md('```js\nconst a = 1 < 2;\n```').includes('&lt;'), '代码块也要转义');
assert.strictEqual(chat.cleanForDisplay('答案\n编号\n[1] 来源'), '答案\n\n[1] 来源');

const settingsWin = loadFactory('settings-form.js');
assert.strictEqual(typeof settingsWin.createSettingsForm, 'function', '设置表单模块应导出工厂');
const fakeEl = { value: '', checked: false, disabled: false, title: '', trim: () => '' };
const settings = settingsWin.createSettingsForm({
  $: () => fakeEl,
  state: { settings: {}, info: {} },
  gpuBackend: () => 'cpu',
  onAfterFill: () => {},
});
assert.deepStrictEqual(Object.keys(settings).sort(), ['collectSettings', 'fillSettings', 'syncImageAutoSize', 'updateThinkingControls']);
for (const fn of Object.values(settings)) assert.strictEqual(typeof fn, 'function');
const patch = settings.collectSettings();
assert.strictEqual(patch.port, 18080, '空端口应回落到默认端口');
assert.strictEqual(patch.provider, '', 'provider 由选择框决定，空值保留空串');
assert.strictEqual(patch.gpuBackend, 'cpu', '运行时目录为空时 GPU 后端回落到 CPU');
fakeEl.checked = true;
settings.syncImageAutoSize();
assert.strictEqual(fakeEl.disabled, true, '自动分辨率开启时应禁用宽高输入');

const flowWin = loadFactory('chat-flow.js');
assert.strictEqual(typeof flowWin.createChatFlow, 'function', '对话流程模块应导出工厂');
const flow = flowWin.createChatFlow({
  api: { invoke: async () => ({}), on: () => {}, send: () => {} },
  $: () => ({ classList: { contains: () => false, add: () => {}, remove: () => {} } }),
  $$: () => [],
  esc: s => String(s),
  state: { messages: [], assistants: new Map(), settings: {}, attachments: [] },
  toast: () => {},
  switchView: () => {},
  addMessage: () => ({ wrap: {}, body: {}, bub: {} }),
  md: s => String(s),
  cleanForDisplay: s => String(s),
  renderKbSources: () => {},
  renderToolMedia: () => {},
  renderTrajectory: () => {},
  ensureToolChip: () => {},
  attachToolDetail: () => {},
  scrollBottom: () => {},
  nearBottom: () => true,
  followStreamOn: () => {},
  scheduleStreamRender: () => {},
  renderAttachments: () => {},
  autoGrow: () => {},
  refreshSessionSidebar: () => {},
  isRemoteActive: () => false,
});
assert.deepStrictEqual(Object.keys(flow).sort(), ['clearChat', 'handleEvent', 'newChat', 'renderWelcome', 'retryMessage', 'send', 'stopStreaming']);
for (const fn of Object.values(flow)) assert.strictEqual(typeof fn, 'function');
assert.strictEqual(flow.handleEvent({ id: 'missing', type: 'delta', text: 'x' }), undefined, '未知流事件应安全忽略');

for (const file of ['browser.js', 'knowledge.js', 'workspace.js', 'model-library.js', 'engines.js', 'model-roles.js', 'media-tools.js', 'chat-render.js', 'chat-flow.js', 'settings-form.js']) {
  const src = fs.readFileSync(path.join(moduleDir, file), 'utf8');
  assert.ok(!/^(?:\$\(|document\.)/m.test(src), file + ' 不应在加载阶段直接访问 DOM');
}

console.log('renderer-modules PASS');
