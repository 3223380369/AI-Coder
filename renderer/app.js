'use strict';

const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));

const S = {
  info: null,
  settings: null,
  models: [],
  sessionId: '',
  messages: [],
  streaming: false,
  streamId: '',
  assistants: new Map(),
  attachments: [],
  editorFile: '',
  treeRoot: '',
  currentSources: [],
  pendingPrompt: null,
  pendingConfirm: null,
  lastRunError: false,
};

let monacoEditor = null;
let pendingCode = '';

function editorLanguage(rel) {
  const ext = String(rel || '').split('.').pop().toLowerCase();
  const map = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript', jsx: 'javascript',
    json: 'json', html: 'html', htm: 'html', css: 'css', scss: 'scss', md: 'markdown', py: 'python', java: 'java',
    c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cs: 'csharp', go: 'go', rs: 'rust', php: 'php', sh: 'shell', bat: 'bat', ps1: 'powershell', yml: 'yaml', yaml: 'yaml', xml: 'xml', sql: 'sql' };
  return map[ext] || 'plaintext';
}

function getEditorText() { return monacoEditor ? monacoEditor.getValue() : pendingCode; }

function setEditorText(text, rel) {
  pendingCode = String(text == null ? '' : text);
  if (!monacoEditor) return;
  const model = monacoEditor.getModel();
  monaco.editor.setModelLanguage(model, editorLanguage(rel || S.editorFile));
  monacoEditor.setValue(pendingCode);
  monacoEditor.layout();
}

function focusEditor() { if (monacoEditor) monacoEditor.focus(); }

function initMonaco() {
  if (monacoEditor || !window.monaco) return;
  monaco.editor.defineTheme('coder-dark', {
    base: 'vs-dark', inherit: true, rules: [
      { token: 'comment', foreground: '5f6b80', fontStyle: 'italic' },
      { token: 'keyword', foreground: '8ab4ff' },
      { token: 'string', foreground: 'a5d6a7' },
      { token: 'number', foreground: 'f0b45a' },
      { token: 'type', foreground: '7fd1c8' },
    ], colors: {
      'editor.background': '#0e1116', 'editor.foreground': '#dbe4f5',
      'editor.lineHighlightBackground': '#141922', 'editorGutter.background': '#0c0f13',
      'editorLineNumber.foreground': '#475166', 'editorLineNumber.activeForeground': '#8fa9dd',
      'editor.selectionBackground': '#26406e', 'editorCursor.foreground': '#8ab4ff',
      'editorIndentGuide.background1': '#1b2029', 'editorWidget.background': '#171b22',
      'editorSuggestWidget.background': '#171b22', 'editorSuggestWidget.border': '#303a4b',
    },
  });
  monacoEditor = monaco.editor.create(document.getElementById('editor'), {
    value: pendingCode, language: editorLanguage(S.editorFile), theme: 'coder-dark',
    automaticLayout: true, fontFamily: '"Cascadia Mono", Consolas, monospace', fontSize: 13,
    lineHeight: 21, minimap: { enabled: true, scale: 1, showSlider: 'mouseover' },
    scrollBeyondLastLine: false, smoothScrolling: true, cursorBlinking: 'smooth',
    renderLineHighlight: 'all', padding: { top: 8, bottom: 8 }, tabSize: 2, wordWrap: 'off',
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
  });
}

window.MonacoEnvironment = {
  getWorkerUrl: () => new URL('../assets/monaco/vs/base/worker/workerMain.js', location.href).href,
};
require.config({ paths: { vs: '../assets/monaco/vs' } });
require(['vs/editor/editor.main'], () => {
  try { initMonaco(); } catch (e) { console.error('Monaco init failed', e); }
});

function toast(msg, isErr) {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast' + (isErr ? ' err' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

// 弹窗层级：后打开的窗口必须压在先打开的上面，否则“在面板里再弹确认框”时确认框会被面板遮住、按钮点不动。
let modalZ = 40;
function openModal(id) {
  const el = $('#' + id);
  if (!el) return;
  el.classList.remove('hidden');
  el.style.zIndex = String(++modalZ);
}
function closeModal(id) {
  const el = $('#' + id);
  if (!el) return;
  el.classList.add('hidden');
  el.style.zIndex = '';
}
$$('[data-close]').forEach(b => b.addEventListener('click', () => closeModal(b.dataset.close)));

function askText(title, label, value) {
  return new Promise(resolve => {
    $('#promptTitle').textContent = title;
    $('#promptLabel').textContent = label || '';
    $('#promptInput').value = value || '';
    S.pendingPrompt = resolve;
    openModal('promptModal');
    setTimeout(() => $('#promptInput').focus(), 60);
  });
}
$('#promptOk').addEventListener('click', () => {
  const v = $('#promptInput').value;
  closeModal('promptModal');
  if (S.pendingPrompt) { const f = S.pendingPrompt; S.pendingPrompt = null; f(v); }
});
$('#promptInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('#promptOk').click(); });

function confirmBox(text) {
  return new Promise(resolve => {
    $('#confirmText').textContent = text;
    S.pendingConfirm = resolve;
    openModal('confirmModal');
  });
}
$('#confirmOk').addEventListener('click', () => {
  closeModal('confirmModal');
  if (S.pendingConfirm) { const f = S.pendingConfirm; S.pendingConfirm = null; f(true); }
});
$$('[data-close="confirmModal"]').forEach(b => b.addEventListener('click', () => {
  if (S.pendingConfirm) { const f = S.pendingConfirm; S.pendingConfirm = null; f(false); }
}));

// ---------------------------------------------------------------- 命令面板

function paletteCommands() {
  return [
    { icon: '＋', name: '新建对话', hint: 'Ctrl+N', run: newChat },
    { icon: '◷', name: '历史与回收站', hint: '', run: () => { refreshHistory(); openModal('historyModal'); } },
    { icon: '▤', name: '显示 / 隐藏会话侧栏', hint: '', run: toggleChatSide },
    { icon: '⌂', name: '打开工作区文件夹', hint: '', run: () => { $('#btnOpenWorkspace').click(); switchView('code'); } },
    { icon: '⟳', name: '刷新资源管理器', hint: '', run: () => Workspace.loadTree() },
    { icon: '＋', name: '新建文件', hint: '', run: () => $('#btnNewFile').click() },
    { icon: '▶', name: '运行当前 JS', hint: '', run: () => $('#btnRunJs').click() },
    { icon: '◆', name: '加载本地模型', hint: 'GGUF', run: () => $('#btnLoadModel').click() },
    { icon: '■', name: '卸载模型', hint: '', run: () => $('#btnUnloadModel').click() },
    { icon: '✓', name: '一键自检', hint: '', run: () => $('#btnCheck').click() },
    { icon: '◎', name: '打开浏览器页', hint: '', run: () => switchView('browser') },
    { icon: '＋', name: '浏览器新标签页', hint: '', run: () => $('#bNewTab').click() },
    { icon: '⚙', name: '打开设置', hint: '', run: () => switchView('settings') },
  ];
}

let paletteItems = [];
let paletteIndex = 0;

function openPalette() {
  const modal = $('#paletteModal');
  modal.classList.remove('hidden');
  $('#paletteInput').value = '';
  renderPalette('');
  setTimeout(() => $('#paletteInput').focus(), 40);
}
function closePalette() { $('#paletteModal').classList.add('hidden'); }

function renderPalette(q) {
  const list = $('#paletteList');
  const needle = String(q || '').trim().toLowerCase();
  paletteItems = paletteCommands().filter(c => !needle || c.name.toLowerCase().includes(needle) || (c.hint || '').toLowerCase().includes(needle));
  paletteIndex = 0;
  list.innerHTML = '';
  if (!paletteItems.length) { list.innerHTML = '<div class="palette-empty">没有匹配的命令</div>'; return; }
  paletteItems.forEach((c, i) => {
    const el = document.createElement('div');
    el.className = 'palette-item' + (i === 0 ? ' active' : '');
    el.innerHTML = `<span class="pi-icon">${esc(c.icon)}</span><span class="pi-name">${esc(c.name)}</span><span class="pi-hint">${esc(c.hint || '')}</span>`;
    el.addEventListener('click', () => { closePalette(); c.run(); });
    list.appendChild(el);
  });
}

function highlightPalette() {
  $$('.palette-item').forEach((el, i) => el.classList.toggle('active', i === paletteIndex));
  const active = $('.palette-item.active');
  if (active) active.scrollIntoView({ block: 'nearest' });
}

$('#paletteInput').addEventListener('input', e => renderPalette(e.target.value));
$('#paletteInput').addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); closePalette(); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = Math.min(paletteItems.length - 1, paletteIndex + 1); highlightPalette(); return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = Math.max(0, paletteIndex - 1); highlightPalette(); return; }
  if (e.key === 'Enter') { e.preventDefault(); const c = paletteItems[paletteIndex]; if (c) { closePalette(); c.run(); } }
});
$('#paletteModal').addEventListener('click', e => { if (e.target.id === 'paletteModal') closePalette(); });

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || (e.shiftKey && (e.key === 'p' || e.key === 'P')))) {
    e.preventDefault();
    openPalette();
  }
  if (e.key === 'Escape' && !$('#paletteModal').classList.contains('hidden')) closePalette();
});

function switchView(name) {
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + name));
  $$('.nav-btn, .view-tab').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  if (name === 'code' && !S.treeRoot) Workspace.loadTree();
  if (name === 'settings') { fillSettings(); refreshModels(); }
  if (name === 'browser') BrowserPanel.ensure();
  if (name === 'chat') refreshSessionSidebar();
  const labels = { chat: '对话 · 本地推理', code: S.editorFile || '资源管理器', browser: '内置浏览器', settings: '设置' };
  $('#tabPath').textContent = labels[name] || '';
}
$$('.nav-btn, .view-tab').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));

// ---------------------------------------------------------------- Markdown

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
const baseName = p => String(p || '').split(/[\\/]/).pop();

// 媒体输入与生成集中在 media-tools.js：附件、拖放、转写、TTS、抽帧、探测、录音。
const MediaTools = createMediaTools({
  api, $, state: S, toast, confirmBox, baseName: p => baseName(p), autoGrow,
});
const { speak, renderAttachments } = MediaTools;
MediaTools.bind();

// 消息渲染已迁到 renderer/modules/chat-render.js，由 ChatRender 注入。
// 保留同名局部绑定，聊天流、历史回放和工具事件不需要改调用点。
const ChatRender = createChatRender({
  $, esc, state: S, toast,
  speak: text => speak(text),
  retryMessage: wrap => retryMessage(wrap),
  scrollBottom: () => scrollBottom(),
});
const {
  cleanForDisplay, inline, mdTable, md,
  renderKbSources, renderToolMedia, renderTrajectory,
  ensureToolChip, attachToolDetail, addMessage,
} = ChatRender;

// 对话流程集中在 chat-flow.js：发送、停止、新会话、运行状态、流事件。
const ChatFlow = createChatFlow({
  api, $, $$, esc, state: S, toast, switchView,
  addMessage, md, cleanForDisplay, renderKbSources, renderToolMedia,
  renderTrajectory, ensureToolChip, attachToolDetail,
  scrollBottom, nearBottom, followStreamOn, scheduleStreamRender,
  renderAttachments, autoGrow, refreshSessionSidebar,
  isRemoteActive: () => EnginePanel.isRemoteActive(),
});
const { send, newChat, clearChat, renderWelcome, retryMessage, handleEvent } = ChatFlow;
api.on('chat:event', handleEvent);

// 设置表单集中在 settings-form.js：字段回填、保存收集、思考参数、图片尺寸联动。
const SettingsForm = createSettingsForm({
  $, state: S,
  gpuBackend: () => EnginePanel.gpuBackend(),
  onAfterFill: () => {
    renderModelDirs();
    Knowledge.refresh();
    refreshTools();
    EnginePanel.refresh();
    ModelRoles.refreshRoleMatrix(false);
  },
});
const { fillSettings, collectSettings, syncImageAutoSize, updateThinkingControls } = SettingsForm;

function scrollBottom() {
  const m = $('#messages');
  m.scrollTop = m.scrollHeight;
}

// 判断用户是否还停留在底部附近。流式输出时只有这时才自动跟随，
// 用户向上翻阅历史时不再被每个 token 强行拉回底部。
function nearBottom() {
  const m = $('#messages');
  return m.scrollHeight - m.scrollTop - m.clientHeight < 90;
}

// 流式回答跟随开关：新回答开始时强制跟随；用户向上滚动后停止跟随，
// 滚回底部或发送新消息时恢复。避免长回答只显示开头几行、看起来像被截断。
S.followStream = true;
// 只有用户真正用滚轮/触摸/键盘翻页才算“主动离开底部”；程序化 scrollTop 不置位，
// 否则长研究在追加来源时会被误判为用户上翻，结束后停在工具轨迹看不到结论。
S.userScrolled = false;
$('#messages').addEventListener('wheel', () => { S.userScrolled = true; }, { passive: true });
$('#messages').addEventListener('touchmove', () => { S.userScrolled = true; }, { passive: true });
$('#messages').addEventListener('keydown', () => { S.userScrolled = true; });
$('#messages').addEventListener('scroll', () => {
  S.followStream = nearBottom();
}, { passive: true });
function followStreamOn() { S.followStream = true; S.userScrolled = false; }

function appendStreamCursor(body) {
  const c = document.createElement('span');
  c.className = 'cursor';
  let target = body.lastElementChild;
  // 光标放进最后一个文本块内部，避免它在块元素后面单独占一行；结束时移除不会让正文高度突然缩短。
  while (target && /^(UL|OL|DIV|SECTION|ARTICLE)$/.test(target.tagName) && target.lastElementChild) {
    target = target.lastElementChild;
  }
  if (target && /^(P|LI|H[1-6]|PRE|BLOCKQUOTE|TD|TH)$/.test(target.tagName)) target.appendChild(c);
  else body.appendChild(c);
  return c;
}

function renderStreamNow(a) {
  if (!a || !a.el || !a.el.body) return;
  if (!a.streamingDone && a.lastRendered === a.content) return;
  a.lastRendered = a.content;
  a.el.body.innerHTML = md(a.content);
  if (!a.streamingDone) appendStreamCursor(a.el.body);
}

function scheduleStreamRender(a) {
  if (a.renderRaf) return;
  a.renderRaf = requestAnimationFrame(() => {
    a.renderRaf = 0;
    renderStreamNow(a);
    if (S.followStream || nearBottom()) scrollBottom();
  });
}

$('#btnSend').addEventListener('click', send);
$('#btnStop').addEventListener('click', () => { if (S.streamId) api.send('chat:abort', S.streamId); });
$('#input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
});
function autoGrow() {
  const t = $('#input');
  t.style.height = 'auto';
  t.style.height = Math.min(170, t.scrollHeight) + 'px';
}
$('#input').addEventListener('input', autoGrow);
$('#btnHistory').addEventListener('click', () => { refreshHistory(); openModal('historyModal'); });
// 文件检查点：列出快照并按需整体回滚
async function refreshCheckpoints() {
  const box = $('#checkpointList');
  if (!box) return;
  box.innerHTML = '';
  let items = [];
  try {
    const r = await api.invoke('checkpoints:list', (S.settings && S.settings.workspace) || '');
    items = (r && r.items) || [];
  } catch (_) {}
  if (!items.length) {
    box.innerHTML = '<div class="run-empty">还没有检查点。让 AI 改过一次文件后就会生成。</div>';
    return;
  }
  for (const it of items) {
    const row = document.createElement('div');
    row.className = 'history-item';
    const title = document.createElement('div');
    title.className = 'h-title';
    title.textContent = (it.tool || '工具') + ' · ' + (it.files || []).slice(0, 2).join('、') + ((it.files || []).length > 2 ? ' 等 ' + it.files.length + ' 个文件' : '');
    const meta = document.createElement('div');
    meta.className = 'h-meta';
    meta.textContent = String(it.at || '').replace('T', ' ').slice(0, 19);
    const btn = document.createElement('button');
    btn.className = 'small-btn';
    btn.textContent = '回滚到这里';
    btn.addEventListener('click', async () => {
      const ok = await confirmBox('把文件恢复到「' + (it.at || '') + '」的状态？当前内容会先自动存一份新快照。');
      if (!ok) return;
      btn.disabled = true;
      btn.textContent = '回滚中';
      try {
        const r = await api.invoke('checkpoints:restore', { id: it.id, workspace: (S.settings && S.settings.workspace) || '' });
        if (r && r.ok) toast('已回滚 ' + (r.restored || []).length + ' 个文件');
        else toast('回滚未完全成功：' + ((r && (r.error || (r.failed || []).join('；'))) || '未知错误'));
        if (window.Workspace && Workspace.loadTree) Workspace.loadTree();
        refreshCheckpoints();
      } catch (e) {
        toast('回滚失败：' + (e.message || e));
        btn.disabled = false;
        btn.textContent = '回滚到这里';
      }
    });
    row.appendChild(title);
    row.appendChild(meta);
    row.appendChild(btn);
    box.appendChild(row);
  }
}
$('#btnCheckpoints') && $('#btnCheckpoints').addEventListener('click', () => { refreshCheckpoints(); openModal('checkpointModal'); });
// 请求收据：一个请求一行，点开看这次请求调了哪些工具、各花多久、哪个失败
function fmtMs(ms) {
  const n = Number(ms) || 0;
  return n >= 1000 ? (n / 1000).toFixed(1) + ' 秒' : n + ' 毫秒';
}
async function refreshReceipts() {
  const box = $('#receiptList');
  if (!box) return;
  box.innerHTML = '';
  let items = [];
  try {
    const r = await api.invoke('receipts:recent', 10);
    items = (r && r.items) || [];
  } catch (_) {}
  if (!items.length) {
    box.innerHTML = '<div class="run-empty">还没有收据。发一条消息后会记录这次请求用了哪些工具。</div>';
    return;
  }
  for (const it of items) {
    const row = document.createElement('div');
    row.className = 'history-item receipt-row';
    row.style.cursor = 'pointer';
    const title = document.createElement('div');
    title.className = 'h-title';
    title.textContent = (it.text || '（无文字请求）').slice(0, 40)
      + ' · ' + it.tools + ' 个工具' + (it.fails ? ' · ' + it.fails + ' 个失败' : '');
    const meta = document.createElement('div');
    meta.className = 'h-meta';
    meta.textContent = String(it.at || '').replace('T', ' ').slice(0, 19)
      + ' · 请求 ' + fmtMs(it.wallMs != null ? it.wallMs : it.totalMs)
      + ' · 工具合计 ' + fmtMs(it.toolsMs != null ? it.toolsMs : it.totalMs)
      + (it.slowest ? ' · 最慢 ' + it.slowest.tool + ' ' + fmtMs(it.slowest.ms) : '');
    row.appendChild(title);
    row.appendChild(meta);
    row.addEventListener('click', async () => {
      // 再点一次收起，便于快速对照多个请求
      const open = row.querySelector('.receipt-detail');
      if (open) { open.remove(); return; }
      let r = null;
      try { r = await api.invoke('receipts:get', it.runId); } catch (e) { toast('读取收据失败：' + (e.message || e)); return; }
      if (!r || !r.ok) { toast('读取收据失败：' + ((r && r.error) || '未知错误')); return; }
      const det = document.createElement('div');
      det.className = 'h-meta receipt-detail';
      det.style.whiteSpace = 'pre-wrap';
      det.style.margin = '6px 0 2px';
      // 退出码只在真跑了外部命令时才有；没跑命令的工具不显示，免得把“没有退出码”看成“退出码 0”
      const exitText = t => (t.exit === null || t.exit === undefined || t.exit === '')
        ? ''
        : '（退出码 ' + t.exit + (Number(t.exit) === 0 ? '，成功' : '，非 0') + '）';
      det.textContent = '请求总耗时 ' + fmtMs(r.wallMs) + ' · 工具合计 ' + fmtMs(r.toolsMs) + ' · 失败 ' + (r.fails || 0) + '\n'
        + ((r.tools || []).length
          ? (r.tools || []).map(t => '· ' + t.tool + ' ' + fmtMs(t.ms) + exitText(t) + (t.ok ? '' : '（失败：' + String(t.error || '无输出').slice(0, 40) + '）')).join('\n')
          : '这次请求没有调用工具');
      row.appendChild(det);
    });
    box.appendChild(row);
  }
}
$('#btnReceipts') && $('#btnReceipts').addEventListener('click', () => { refreshReceipts(); openModal('receiptModal'); });
// 新快照产生后，如果检查点面板正开着就即时刷新，避免看到旧列表
api.on('checkpoint:new', () => {
  const m = $('#checkpointModal');
  if (m && !m.classList.contains('hidden')) refreshCheckpoints();
});

$('#btnNew').addEventListener('click', newChat);
$('#modelPill').addEventListener('click', () => { switchView('settings'); setTimeout(() => $('#card-model') && $('#card-model').scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); });
$('#btnModelLibrary').addEventListener('click', () => { switchView('settings'); setTimeout(() => $('#card-library') && $('#card-library').scrollIntoView({ behavior: 'smooth', block: 'start' }), 30); });
$('#btnRunToggle').addEventListener('click', () => {
  const p = $('#runPanel');
  if (!p) return;
  p.classList.toggle('hidden');
  $('#btnRunToggle').classList.toggle('on', !p.classList.contains('hidden'));
});
$$('.settings-nav-btn').forEach(b => b.addEventListener('click', () => {
  $$('.settings-nav-btn').forEach(x => x.classList.remove('active'));
  b.classList.add('active');
  navLockTarget = b.dataset.target;
  clearTimeout(navLockTimer);
  navLockTimer = setTimeout(() => { navLockTarget = null; }, 1200);
  const t = document.getElementById(b.dataset.target);
  if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
}));
let navLockTarget = null;
let navLockTimer = null;
const settingsScroller = document.querySelector('.settings-main');
if (settingsScroller) {
  let navTick = 0;
  settingsScroller.addEventListener('scroll', () => {
    if (navTick) return;
    navTick = requestAnimationFrame(() => {
      navTick = 0;
      if (navLockTarget) {
        $$('.settings-nav-btn').forEach(x => x.classList.toggle('active', x.dataset.target === navLockTarget));
        return;
      }
      const cards = $$('.settings-main .setting-card');
      const top = settingsScroller.getBoundingClientRect().top + 24;
      let cur = cards[0];
      for (const c of cards) if (c.getBoundingClientRect().top <= top) cur = c;
      if (!cur) return;
      $$('.settings-nav-btn').forEach(x => x.classList.toggle('active', x.dataset.target === cur.id));
    });
  });
}
$('#btnSideNew').addEventListener('click', newChat);
$('#btnSideHistory').addEventListener('click', () => { refreshHistory(); openModal('historyModal'); });
$('#btnToggleSide').addEventListener('click', toggleChatSide);
$('#menuView').addEventListener('click', toggleChatSide);
$('#menuFile').addEventListener('click', () => { $('#btnOpenWorkspace').click(); switchView('code'); });
$('#menuEdit').addEventListener('click', () => {
  if ($('#view-code').classList.contains('active')) { focusEditor(); return; }
  switchView('chat'); $('#input').focus();
});
$('#menuHelp').addEventListener('click', () => toast('AI 码匠 PC · 本地模型 · 内置 llama.cpp · Ctrl+K 命令面板'));

function toggleChatSide() {
  const side = $('#chatSide');
  if (!side) return;
  side.classList.toggle('hidden');
}
$('#btnShowTrash').addEventListener('click', showTrash);
$('#btnPurgeTrash').addEventListener('click', async () => {
  const files = await api.invoke('sessions:trash');
  if (!files || !files.length) { toast('回收站已经是空的'); return; }
  if (!(await confirmBox('清空回收站里的 ' + files.length + ' 个对话？\n\n此操作不可恢复。'))) return;
  const r = await api.invoke('sessions:purgeAll');
  if (!r || !r.ok) { toast((r && r.error) || '清空失败', true); return; }
  toast('已清空回收站（' + (r.count || 0) + ' 个）');
  await showTrash();
});
$('#chipResearch').addEventListener('click', e => e.currentTarget.classList.toggle('on'));
$('#chipKb').addEventListener('click', e => e.currentTarget.classList.toggle('on'));
$('#chipAgent').addEventListener('click', e => e.currentTarget.classList.toggle('on'));

// 快捷入口在 renderWelcome 中绑定；旧静态欢迎卡已移除

// ---------------------------------------------------------------- 流事件

api.on('model:status', st => {
  // 嵌入/重排是独立服务，不能覆盖主对话模型的状态栏。
  if (st.kind === 'embed' || st.kind === 'rerank') return;
  const pill = $('#modelPillText');
  const dot = $('#modelDot');
  dot.className = 'dot';
  if (st.state === 'ready') {
    dot.classList.add('ready');
    const name = st.model ? String(st.model).split(/[\\/]/).pop().replace(/\.gguf$/i, '') : '模型';
    pill.textContent = name + ' · 已加载';
    $('#statusPort').textContent = st.port ? '端口 ' + st.port : '端口 —';
    $('#statusCtx').textContent = st.nCtx ? 'ctx ' + st.nCtx : 'ctx —';
  }
  else if (st.state === 'starting') { dot.classList.add('loading'); pill.textContent = '正在加载…'; }
  else if (st.state === 'error') { dot.classList.add('error'); pill.textContent = '模型错误'; }
  else if (st.state === 'stopped') { pill.textContent = '模型未加载'; }
  $('#modelStatus').textContent = st.message || '';
  $('#statusModel').textContent = pill.textContent;
  $('#statusDot').className = dot.className;
});

// ---------------------------------------------------------------- 附件

// ---------------------------------------------------------------- 设置

async function refreshTools() {
  const r = await api.invoke('tools:list');
  const list = Array.isArray(r) ? r : [];
  const box = $('#toolList');
  if (box) box.textContent = list.map(t => '• ' + t.name + ' — ' + (t.description || '').slice(0, 64)).join('\n') || '没有加载到扩展工具';
  const hint = $('#toolListHint');
  if (hint) hint.textContent = list.length ? '已加载 ' + list.length + ' 个可调用工具' : '';
}
// 外部工具是后台连上服务器后才注册的，连完由主进程通知，界面跟着刷新一次。
api.on('tools:changed', () => { if ($('#toolList')) refreshTools(); });

async function useModelPack(pack, files) {
  const main = files.find(f => !f.mmproj);
  const mm = files.find(f => f.mmproj);
  const supported = ['main', 'vision', 'asr', 'tts', 'musicgen', 'rerank', 'embed', 'video'].includes(pack.role);
  if (!supported) {
    toast('该模型属于「' + (pack.role || '其他') + '」角色，当前没有对应设置槽位', true);
    return;
  }
  const next = Object.assign({}, S.settings);
  const dirOf = p => String(p || '').replace(/[\\/][^\\/]+$/, '');
  if (pack.role === 'main') {
    if (main) next.chatModel = main.path;
    if (mm) next.mmproj = mm.path;
  } else if (pack.role === 'vision') {
    if (main) next.visionModel = main.path;
    if (mm) next.visionMmproj = mm.path;
  } else if (pack.role === 'asr') {
    if (pack.runtime === 'audio.cpp') {
      if (main) next.asrLocalModel = main.path;
      if (main) next.asrLocalModelDir = dirOf(main.path);
      next.asrEngine = 'local';
    } else {
      if (main) next.asrModel = main.path;
      if (mm) next.asrMmproj = mm.path;
    }
  } else if (pack.role === 'tts') {
    if (main) next.ttsLocalModel = main.path;
    if (main) next.ttsLocalModelDir = dirOf(main.path);
    next.ttsEngine = 'local';
  } else if (pack.role === 'musicgen') {
    if (main) next.musicLocalModel = main.path;
    if (main) next.musicLocalModelDir = dirOf(main.path);
    if (pack.engineFamily) next.musicLocalFamily = pack.engineFamily;
    next.musicGenEngine = 'local';
  } else if (pack.role === 'video') {
    const diffusionFile = files.find(f => f.kind === 'diffusion')
      || files.find(f => !/vae|umt5|t5|text/i.test(f.name) && /\.(gguf|safetensors)$/i.test(f.name));
    const vaeFile = files.find(f => f.kind === 'vae') || files.find(f => /vae/i.test(f.name));
    const textFile = files.find(f => f.kind === 'textEncoder') || files.find(f => /umt5|t5xxl|text.?encoder/i.test(f.name));
    if (diffusionFile) next.videoLocalModel = diffusionFile.path;
    if (vaeFile) next.videoLocalVae = vaeFile.path;
    if (textFile) next.videoLocalTextEncoder = textFile.path;
    if (pack.engineFamily) next.videoLocalFamily = pack.engineFamily;
    next.videoEngine = 'local';
  } else if (pack.role === 'rerank') {
    next.rerankModel = files[0].path;
  } else if (pack.role === 'embed') {
    next.embeddingModel = files[0].path;
  }
  S.settings = await api.invoke('settings:save', next);
  fillSettings();
  refreshModels();
  toast('已填入对应角色设置，可在「专用模型」里核对');
}

async function useNearbyModel(pack, near) {
  const supported = ['main', 'vision', 'asr', 'rerank', 'embed'].includes(pack.role);
  if (!supported) {
    toast('同族文件属于代码/其他角色，暂不填入设置', true);
    return;
  }
  const isMm = !!near.mmproj;
  const next = Object.assign({}, S.settings);
  if (pack.role === 'main') {
    if (isMm) next.mmproj = near.path; else next.chatModel = near.path;
  } else if (pack.role === 'vision') {
    if (isMm) next.visionMmproj = near.path; else next.visionModel = near.path;
  } else if (pack.role === 'asr') {
    if (isMm) next.asrMmproj = near.path; else next.asrModel = near.path;
  } else if (pack.role === 'rerank') {
    next.rerankModel = near.path;
  } else if (pack.role === 'embed') {
    next.embeddingModel = near.path;
  }
  S.settings = await api.invoke('settings:save', next);
  fillSettings();
  refreshModels();
  toast('已填入本机同族模型：' + near.name);
}

function selectPath(sel, value) {
  if (!sel || !value) return;
  const norm = x => String(x || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const hit = Array.from(sel.options || []).find(o => norm(o.value) === norm(value));
  if (hit) sel.value = hit.value;
}

async function refreshModels() {
  const dirs = (S.settings && S.settings.modelDirs) || [];
  const r = await api.invoke('models:scan', dirs);
  S.models = Array.isArray(r) ? r : [];
  const chat = $('#setChatModel'), mm = $('#setMmproj'), em = $('#setEmbedModel'), list = $('#modelList');
  const aux = $('#setAuxModel'), auxMm = $('#setAuxMmproj');
  const search = $('#setSearchModel'), searchMm = $('#setSearchMmproj');
  const vision = $('#setVisionModel'), visionMm = $('#setVisionMmproj');
  const asr = $('#setAsrModel'), asrMm = $('#setAsrMmproj');
  const translate = $('#setTranslateModel'), translateMm = $('#setTranslateMmproj');
  const coder = $('#setCoderModel');
  const imageLocal = $('#setImageLocalModel');
  const music = $('#setMusicModel'), musicMm = $('#setMusicMmproj');
  const rerank = $('#setRerankModel');
  const textSelects = [aux, search, vision, asr, translate, coder, music, rerank];
  const mmSelects = [auxMm, searchMm, visionMm, asrMm, translateMm, musicMm];
  chat.innerHTML = '<option value="">选择对话模型…</option>';
  mm.innerHTML = '<option value="">不使用视觉投影</option>';
  em.innerHTML = '<option value="">不使用嵌入模型</option>';
  aux.innerHTML = '<option value="">不使用辅助多模态模型</option>';
  auxMm.innerHTML = '<option value="">不使用辅助视觉投影</option>';
  search.innerHTML = '<option value="">不使用联网研究辅助模型</option>';
  searchMm.innerHTML = '<option value="">不使用搜索模型投影</option>';
  vision.innerHTML = '<option value="">不使用专用视觉模型</option>';
  visionMm.innerHTML = '<option value="">不使用视觉 mmproj</option>';
  asr.innerHTML = '<option value="">不使用专用语音模型</option>';
  asrMm.innerHTML = '<option value="">不使用音频 mmproj</option>';
  translate.innerHTML = '<option value="">不使用专用翻译模型</option>';
  translateMm.innerHTML = '<option value="">不使用翻译 mmproj</option>';
  coder.innerHTML = '<option value="">复用主模型（不启用独立代码模型）</option>';
  imageLocal.innerHTML = '<option value="">不使用本地扩散模型</option>';
  music.innerHTML = '<option value="">不使用专用音乐理解模型</option>';
  musicMm.innerHTML = '<option value="">不使用音乐 mmproj</option>';
  rerank.innerHTML = '<option value="">不使用本地重排模型</option>';
  list.innerHTML = '';
  if (!S.models.length) {
    list.innerHTML = '<div class="muted" style="padding:10px">没有扫描到 .gguf。点「添加模型目录」，选你存放模型的文件夹。</div>';
  }
  for (const m of S.models) {
    const opt = document.createElement('option');
    opt.value = m.path; opt.textContent = m.name + ' · ' + sizeText(m.size);
    if (!m.mmproj) chat.appendChild(opt);
    if (m.mmproj) {
      const o = document.createElement('option'); o.value = m.path; o.textContent = m.name; mm.appendChild(o);
      for (const sel of mmSelects) { const mo = document.createElement('option'); mo.value = m.path; mo.textContent = m.name; sel.appendChild(mo); }
    } else {
      for (const sel of textSelects) { const so = document.createElement('option'); so.value = m.path; so.textContent = m.name + ' · ' + sizeText(m.size); sel.appendChild(so); }
    }
    const eo = document.createElement('option'); eo.value = m.path; eo.textContent = m.name; em.appendChild(eo);
    const item = document.createElement('div');
    item.className = 'model-item' + (m.path === S.settings.chatModel ? ' sel' : '');
    item.innerHTML = `<span class="mi-name">${esc(m.name)}</span>${m.mmproj ? '<span class="badge">mmproj</span>' : ''}${m.thinking && m.thinking.kind && m.thinking.kind !== 'none' ? `<span class="badge" title="${esc(m.thinking.note || '')}">思考:${m.thinking.kind === 'always' ? '始终' : '混合'}</span>` : ''}<span class="mi-meta">${esc(m.arch || '')} ${m.quant || ''} ${m.context ? Math.round(m.context / 1024) + 'K' : ''} · ${sizeText(m.size)}</span>`;
    item.addEventListener('click', () => {
      S.settings.chatModel = m.path;
      $('#setChatModel').value = m.path;
      $$('.model-item').forEach(x => x.classList.remove('sel'));
      item.classList.add('sel');
      refreshModelProfile();
    });
    list.appendChild(item);
  }
  if (S.settings.chatModel) selectPath(chat, S.settings.chatModel);
  if (S.settings.mmproj) selectPath(mm, S.settings.mmproj);
  if (S.settings.auxModel) selectPath(aux, S.settings.auxModel);
  if (S.settings.auxMmproj) selectPath(auxMm, S.settings.auxMmproj);
  if (S.settings.searchModel) selectPath(search, S.settings.searchModel);
  if (S.settings.searchMmproj) selectPath(searchMm, S.settings.searchMmproj);
  if (S.settings.visionModel) selectPath(vision, S.settings.visionModel);
  if (S.settings.visionMmproj) selectPath(visionMm, S.settings.visionMmproj);
  if (S.settings.asrModel) selectPath(asr, S.settings.asrModel);
  if (S.settings.asrMmproj) selectPath(asrMm, S.settings.asrMmproj);
  if (S.settings.translateModel) selectPath(translate, S.settings.translateModel);
  if (S.settings.translateMmproj) selectPath(translateMm, S.settings.translateMmproj);
  if (S.settings.coderModel) selectPath(coder, S.settings.coderModel);
  if (S.settings.musicModel) selectPath(music, S.settings.musicModel);
  if (S.settings.musicMmproj) selectPath(musicMm, S.settings.musicMmproj);
  if (S.settings.rerankModel) selectPath(rerank, S.settings.rerankModel);
  if (S.settings.embeddingModel) selectPath(em, S.settings.embeddingModel);
  refreshDiffusionModels().catch(() => {});
  refreshVideoStatus().catch(() => {});
  refreshAudioModels().catch(() => {});
  if (chat.value) refreshModelProfile();
  ModelRoles.refreshAdvice();
  ModelLibrary.refresh();
}

async function refreshDiffusionModels() {
  const sel = $('#setImageLocalModel');
  if (!sel) return;
  const list = await api.invoke('diffusion:models');
  sel.innerHTML = '<option value="">不使用本地扩散模型</option>';
  for (const m of (Array.isArray(list) ? list : [])) {
    const o = document.createElement('option');
    o.value = m.path; o.textContent = m.name + ' · ' + sizeText(m.size);
    sel.appendChild(o);
  }
  if (S.settings.imageLocalModel) {
    if (!Array.from(sel.options).some(o => o.value === S.settings.imageLocalModel)) {
      const o = document.createElement('option');
      o.value = S.settings.imageLocalModel; o.textContent = S.settings.imageLocalModel;
      sel.appendChild(o);
    }
    selectPath(sel, S.settings.imageLocalModel);
  }
  const st = await api.invoke('diffusion:status');
  const hint = $('#imageLocalHint');
  if (hint) {
    hint.textContent = st && st.available
      ? '本地扩散就绪 · ' + (st.model || '').split(/[\\/]/).pop() + ' · ' + (st.files || 0) + ' 个运行时文件 · 提示词不离开本机'
      : '本地扩散未就绪：' + ((st && st.reason) || '缺少运行时或模型') + '。运行时目录可留空用 runtime/sd，也可直接选择模型文件。';
  }
}

async function refreshVideoStatus() {
  const hint = $('#videoLocalHint');
  if (!hint) return;
  try {
    const st = await api.invoke('diffusion:videoStatus');
    hint.textContent = st && st.available
      ? '本地视频扩散就绪 · ' + String(st.family || '').toUpperCase() + ' · ' + (st.model || '').split(/[\\/]/).pop() + ' · 文生视频不离开本机'
      : '本地视频扩散未就绪：' + ((st && st.reason) || '缺少运行时、模型、VAE 或文本编码器') + '。未就绪时自动回退分镜合成。';
  } catch (_) {
    hint.textContent = '本地视频扩散状态读取失败；未就绪时自动回退分镜合成。';
  }
}

async function refreshAudioModels() {
  const sel = $('#setMusicLocalModel');
  if (!sel) return;
  const list = await api.invoke('audio:models');
  sel.innerHTML = '<option value="">不使用本地音乐模型</option>';
  for (const m of (Array.isArray(list) ? list : [])) {
    const o = document.createElement('option');
    o.value = m.path; o.textContent = m.name + ' · ' + sizeText(m.size);
    sel.appendChild(o);
  }
  const configured = S.settings.musicLocalModel || '';
  if (configured) {
    if (!Array.from(sel.options).some(o => o.value === configured)) {
      const o = document.createElement('option');
      o.value = configured; o.textContent = configured;
      sel.appendChild(o);
    }
    selectPath(sel, configured);
  }
  const st = await api.invoke('audio:status');
  const hint = $('#musicLocalHint');
  if (hint) {
    if (st && st.ready) hint.textContent = '本地 audio.cpp 就绪 · ' + (st.model || '').split(/[\\/]/).pop() + ' · ' + (st.family || '') + ' · 全程本机推理';
    else if (st && st.python && st.python.ready) hint.textContent = '本地 MusicGen 就绪 · ' + (st.python.modelDir || '').split(/[\\/]/).pop() + ' · 全程本机推理';
    else hint.textContent = '本地音乐引擎未就绪：' + ((st && st.reason) || (st && st.python && st.python.reason) || '缺少运行时或模型') + '。audio.cpp 运行时目录可留空用 runtime/audio，也可配置 Python + MusicGen 模型目录。';
  }
}

function sizeText(n) {
  if (!n) return '';
  if (n < 1000) return n + ' B';
  if (n < 1000 ** 2) return (n / 1000).toFixed(1) + ' KB';
  if (n < 1000 ** 3) return (n / 1000 ** 2).toFixed(1) + ' MB';
  return (n / 1000 ** 3).toFixed(2) + ' GB';
}

async function refreshModelProfile() {
  const p = $('#setChatModel').value || (S.settings && S.settings.chatModel) || '';
  const out = $('#modelEvalOut');
  if (!p) { out.textContent = '先选择一个对话模型。'; return; }
  out.textContent = '评估中…';
  const r = await api.invoke('models:profile', p);
  if (!r || !r.ok) { out.textContent = (r && r.error) || '评估失败'; return; }
  const x = r.profile;
  out.textContent = [
    `评分 ${'★'.repeat(x.stars)}${'☆'.repeat(5 - x.stars)}  ${x.canLoad ? '可加载' : '内存可能不足'}`,
    `架构 ${x.arch} · ${x.quant} · ${x.sizeGB}GB · 原生上下文 ${x.nativeCtx ? Math.round(x.nativeCtx / 1024) + 'K' : '未知'}`,
    `层数 ${x.layers} · 注意力头 ${x.heads} · KV 头 ${x.kvHeads} · 头维 ${x.keyLen}`,
    `每 token KV ${x.kvPerToken ? Math.round(x.kvPerToken / 1024) + 'KB' : '未知'} · 空闲内存 ${x.freeGB}GB/${x.totalGB}GB`,
    `建议上下文 ${x.recommendedCtx} · 建议线程 ${x.threads}`,
    x.warnings.length ? '提示：' + x.warnings.join('；') : '未发现明显风险。',
  ].join('\n');
  S.thinkingProfile = x.thinking || null;
  S.thinkingRecommendation = x.thinkingRecommendation || null;
  updateThinkingControls(S.thinkingProfile, S.thinkingRecommendation);
  // 0 是“智能/模型原生”，不要用建议值覆盖；建议值只在状态栏展示。
}

function renderModelDirs() {
  const box = $('#modelDirs');
  box.innerHTML = '';
  for (const d of (S.settings.modelDirs || [])) {
    const el = document.createElement('div');
    el.className = 'dir-chip';
    el.innerHTML = `<span title="${esc(d)}">${esc(d)}</span><button title="移除">✕</button>`;
    el.querySelector('button').addEventListener('click', async () => {
      S.settings = await api.invoke('models:removeDir', d);
      renderModelDirs(); refreshModels();
    });
    box.appendChild(el);
  }
}

$('#btnSandboxDoctor').addEventListener('click', async () => {
  const btn = $('#btnSandboxDoctor');
  const out = $('#sandboxDoctorOut');
  const hint = $('#sandboxDoctorHint');
  if (!btn || !out) return;
  btn.disabled = true;
  out.classList.remove('hidden');
  out.textContent = '正在探测本机运行时…';
  if (hint) hint.textContent = '探测中，单个运行时最多 8 秒';
  try {
    const r = await api.invoke('sandbox:doctor');
    out.textContent = (r && r.output) || '检测失败：没有返回结果';
    if (hint) hint.textContent = r && r.ok ? '检测完成，可据此决定运行哪种项目' : '检测失败';
  } catch (e) {
    out.textContent = '检测失败：' + e.message;
    if (hint) hint.textContent = '检测失败';
  } finally {
    btn.disabled = false;
  }
});

$('#view-settings').addEventListener('input', markSettingsDirty);
$('#view-settings').addEventListener('change', markSettingsDirty);
function markSettingsDirty(e) {
  if (e && e.target && e.target.closest && e.target.closest('[data-no-dirty]')) return;
  const hint = $('#saveHint');
  if (!hint) return;
  hint.classList.add('dirty');
  hint.textContent = '有改动，点「保存设置」生效';
}

$('#btnSaveSettings').addEventListener('click', async () => {
  S.settings = await api.invoke('settings:save', collectSettings());
  const hint = $('#saveHint');
  if (hint) {
    hint.classList.remove('dirty');
    hint.textContent = '已保存 · ' + new Date().toLocaleTimeString('zh-CN');
  }
  fillSettings();
  ModelRoles.refreshAdvice();
  await api.invoke('localapi:stop');
  if (S.settings.localApi) {
    const lr = await api.invoke('localapi:start');
    $('#apiHint').textContent = lr.ok ? '已开启 · ' + lr.host + ':' + lr.port : (lr.error || '启动失败');
  }
  if (S.settings.embeddingModel) {
    const r = await api.invoke('models:embedStart');
    if (r && r.ok) toast('嵌入模型已加载');
  }
  toast('设置已保存');
});
$('#btnScanModels').addEventListener('click', refreshModels);
// 引擎面板已迁到 renderer/modules/engines.js；角色矩阵与推荐已迁到 model-roles.js。
$('#btnReloadTools').addEventListener('click', async () => {
  await api.invoke('tools:reload');
  await refreshTools();
  toast('工具已重新加载');
});
$('#btnPackTools').addEventListener('click', async () => {
  const url = $('#setToolPackUrl').value.trim();
  if (!url) { toast('先填工具包清单 URL'); return; }
  S.settings = await api.invoke('settings:save', Object.assign({}, S.settings, { toolPackUrl: url }));
  const r = await api.invoke('tools:ensurePack', true);
  await refreshTools();
  toast(r && r.ok ? '工具包已更新 · ' + (r.count || 0) + ' 个' : '工具包下载失败：' + ((r && r.error) || '未知错误'));
});
// 项目记忆：看看记了什么、要不要清掉
async function refreshMemoryBox() {
  const box = $('#memoryBox');
  if (!box) return;
  let r = null;
  try { r = await api.invoke('memory:list'); } catch (e) { box.textContent = '读取失败：' + (e.message || e); return; }
  if (!r || !r.ok) { box.textContent = '读取失败：' + ((r && r.error) || '未知错误'); return; }
  if (!r.count) { box.textContent = '这个项目还没有记下任何内容。'; return; }
  const names = { goal: '目标', convention: '约定', file: '常用文件', command: '常用命令', fact: '事实' };
  const groups = {};
  for (const it of r.items) {
    const k = names[it.kind] || '其他';
    (groups[k] = groups[k] || []).push('- ' + it.text);
  }
  box.textContent = '共 ' + r.count + ' 条，更新于 ' + (r.updatedAt || '未知') + '\n\n' +
    Object.keys(groups).map(k => k + '：\n' + groups[k].join('\n')).join('\n\n');
}
if ($('#btnMemoryShow')) $('#btnMemoryShow').addEventListener('click', refreshMemoryBox);
if ($('#btnMemoryClear')) $('#btnMemoryClear').addEventListener('click', async () => {
  const r = await api.invoke('memory:clear');
  await refreshMemoryBox();
  toast(r && r.ok ? '项目记忆已清空' : '清空失败：' + ((r && r.error) || '未知错误'));
});
$('#btnTaskLedger').addEventListener('click', async () => {
  const r = await api.invoke('ledger:list', 30);
  const box = $('#toolList');
  if (!r || !r.ok) { box.textContent = '读取长任务台账失败：' + ((r && r.error) || '未知错误'); return; }
  if (!r.tasks.length) { box.textContent = '当前工作区还没有长任务台账。让助手开始一个多步骤任务时，会先写入目标、计划与验收项。'; return; }
  box.textContent = r.tasks.map(t => {
    const okCount = (t.acceptance || []).filter(a => a.status === 'verified').length;
    return (t.active ? '● ' : '  ') + t.id + ' [' + t.status + '] ' + t.title +
      '\n    验收 ' + okCount + '/' + (t.acceptance || []).length +
      '｜检查点 ' + t.checkpoints + '｜更新 ' + (t.updatedAt || '') +
      '\n    目录：' + (t.workspace || '');
  }).join('\n\n');
});
// MCP 审批记录：哪些外部工具在本项目/全局被允许过，可以逐项撤销
async function refreshMcpAllow() {
  const box = $('#mcpAllowBox');
  if (!box) return;
  box.innerHTML = '';
  let r = null;
  try { r = await api.invoke('mcpGuard:list'); } catch (e) { box.textContent = '读取失败：' + (e.message || e); return; }
  if (!r || !r.ok) { box.textContent = '读取失败：' + ((r && r.error) || '未知错误'); return; }
  const block = (title, items, scope) => {
    const head = document.createElement('div');
    head.style.marginTop = '6px';
    head.style.color = '#93a0b8';
    head.textContent = title;
    box.appendChild(head);
    if (!items.length) {
      const none = document.createElement('div');
      none.style.color = '#6f7c92';
      none.textContent = '（无）';
      box.appendChild(none);
      return;
    }
    for (const s of items) {
      for (const t of s.tools) {
        const line = document.createElement('div');
        line.style.display = 'flex';
        line.style.alignItems = 'center';
        line.style.gap = '8px';
        const name = document.createElement('span');
        name.textContent = s.server + ' / '
          + (t === '*' ? '该服务器全部工具' : (t[0] === '!' ? '除 ' + t.slice(1) + ' 外全部' : t));
        const btn = document.createElement('button');
        btn.className = 'small-btn';
        btn.textContent = '撤销';
        btn.addEventListener('click', async () => {
          const res = await api.invoke('mcpGuard:revoke', { server: s.server, tool: t, scope });
          if (res && res.ok) { toast('已撤销，下次调用会重新询问'); refreshMcpAllow(); }
          else toast('撤销失败：' + ((res && res.error) || '未知错误'));
        });
        line.appendChild(name);
        line.appendChild(btn);
        box.appendChild(line);
      }
    }
  };
  block('本项目（' + (r.workspace || '') + '）', r.project || [], 'project');
  block('全局', r.global || [], 'global');
}
$('#btnMcpAllow') && $('#btnMcpAllow').addEventListener('click', refreshMcpAllow);
$('#btnMcpAllowClear') && $('#btnMcpAllowClear').addEventListener('click', async () => {
  const res = await api.invoke('mcpGuard:revoke', { scope: 'project' });
  if (res && res.ok) { toast('已清空本项目的 MCP 允许记录'); refreshMcpAllow(); }
  else toast('清空失败：' + ((res && res.error) || '未知错误'));
});
$('#btnMcpSelfTest') && $('#btnMcpSelfTest').addEventListener('click', async () => {
  const box = $('#mcpSelfTestBox');
  const btn = $('#btnMcpSelfTest');
  if (box) box.textContent = '正在发起一次真实外部工具调用，稍后会弹出授权确认框…';
  btn.disabled = true;
  try {
    const r = await api.invoke('mcpGuard:selfTest', { args: { text: '审批自检' } });
    if (box) {
      box.textContent = r && r.ok
        ? '✓ 真实调用成功：' + (r.server || '') + ' / ' + (r.tool || '') + '\n返回：' + String(r.output || '').slice(0, 300)
        : '× 没有执行：' + ((r && (r.error || r.output)) || '未知原因');
    }
    refreshMcpAllow();
  } catch (e) {
    if (box) box.textContent = '× 自检失败：' + e.message;
  } finally {
    btn.disabled = false;
  }
});
$('#btnMcpProbe') && $('#btnMcpProbe').addEventListener('click', async () => {
  const box = $('#mcpProbeBox');
  const btn = $('#btnMcpProbe');
  if (box) box.textContent = '正在按已保存的配置连接，远程端点会走网络…';
  btn.disabled = true;
  try {
    const r = await api.invoke('mcp:probe');
    if (!r || !r.ok) {
      if (box) box.textContent = '× 连接失败：' + ((r && r.error) || '未知原因');
    } else if (!r.servers || !r.servers.length) {
      if (box) box.textContent = r.note || '没有可连的服务器';
    } else {
      const lines = [];
      for (const s of r.servers) {
        lines.push((s.ok ? '✓ ' : '× ') + s.server + '（' + s.way + '）' + (s.ok ? '：' + (s.tools.length ? s.tools.join('、') : '没有工具') : '：' + s.error));
      }
      if (box) box.textContent = lines.join('\n') + '\n\n（只是列工具，没有调用任何工具，也不会改动数据）';
    }
  } catch (e) {
    if (box) box.textContent = '× 连接失败：' + e.message;
  } finally {
    btn.disabled = false;
  }
});
$('#btnModelEval').addEventListener('click', refreshModelProfile);

// ---- 技能包：本地导入、启停、查看、导出、卸载 ----
async function refreshSkills() {
  const box = $('#skillList');
  if (!box) return;
  box.textContent = '正在读取本地技能…';
  let r;
  try { r = await api.invoke('skills:list'); } catch (e) { r = { ok: false, error: e.message }; }
  box.textContent = '';
  const hint = $('#skillHint');
  if (!r || !r.ok) {
    if (hint) hint.textContent = '× 读取失败：' + ((r && r.error) || '未知原因');
    return;
  }
  const items = r.items || [];
  if (hint) hint.textContent = items.length
    ? '共 ' + items.length + ' 个技能，目录：' + r.root
    : '还没有安装技能。选一个含 SKILL.md 的目录导入，或直接导入单个说明文件。目录：' + r.root;
  for (const it of items) {
    const card = document.createElement('div');
    card.style.border = '1px solid #2a3448';
    card.style.borderRadius = '8px';
    card.style.padding = '8px 10px';
    card.style.background = '#141b26';
    const top = document.createElement('div');
    top.style.display = 'flex';
    top.style.alignItems = 'center';
    top.style.gap = '8px';
    top.style.flexWrap = 'wrap';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !!it.enabled;
    cb.title = '停用后不会进入对话上下文';
    cb.addEventListener('change', async () => {
      const res = await api.invoke('skills:enable', { id: it.id, enabled: cb.checked });
      if (!res || !res.ok) { toast('切换失败：' + ((res && res.error) || '未知错误')); cb.checked = !cb.checked; }
      else refreshSkills();
    });
    const name = document.createElement('strong');
    name.textContent = it.name || it.id;
    const desc = document.createElement('span');
    desc.style.color = '#93a0b8';
    desc.style.fontSize = '12px';
    desc.textContent = it.description || (it.ok ? '（没写用途）' : '（无法解析：' + (it.error || '') + '）');
    top.appendChild(cb);
    top.appendChild(name);
    top.appendChild(desc);
    card.appendChild(top);

    const meta = document.createElement('div');
    meta.style.fontSize = '12px';
    meta.style.marginTop = '4px';
    meta.style.color = '#7f8ca3';
    const bits = [];
    if (it.version) bits.push('版本 ' + it.version);
    bits.push((it.fileCount || 0) + ' 个文件 / ' + Math.round((it.totalBytes || 0) / 1024) + ' KB');
    if (it.dangers && it.dangers.length) bits.push('风险：' + it.dangerText);
    else bits.push('风险：未声明');
    if (it.missing && it.missing.length) bits.push('缺依赖：' + it.missing.join('、'));
    if (it.hasScripts) bits.push('带脚本');
    const warn = (it.warnings || []).filter(Boolean);
    meta.textContent = bits.join(' · ') + (warn.length ? ' · 提醒：' + warn.join('；') : '');
    card.appendChild(meta);

    const ops = document.createElement('div');
    ops.style.display = 'flex';
    ops.style.gap = '8px';
    ops.style.marginTop = '6px';
    const bView = document.createElement('button');
    bView.className = 'small-btn';
    bView.textContent = '看说明';
    const bExport = document.createElement('button');
    bExport.className = 'small-btn';
    bExport.textContent = '导出目录';
    const bExportZip = document.createElement('button');
    bExportZip.className = 'small-btn';
    bExportZip.textContent = '导出压缩包';
    const bDel = document.createElement('button');
    bDel.className = 'small-btn danger';
    bDel.textContent = '卸载';
    const pre = document.createElement('pre');
    pre.style.display = 'none';
    pre.style.whiteSpace = 'pre-wrap';
    pre.style.maxHeight = '260px';
    pre.style.overflow = 'auto';
    pre.style.fontSize = '12px';
    pre.style.lineHeight = '1.6';
    bView.addEventListener('click', async () => {
      if (pre.style.display !== 'none') { pre.style.display = 'none'; return; }
      const res = await api.invoke('skills:read', { id: it.id });
      pre.textContent = res && res.ok
        ? '风险：' + ((res.dangerText || '') || '未声明') + (res.missing && res.missing.length ? '\n缺依赖：' + res.missing.join('、') : '') + '\n\n' + String(res.body || '').slice(0, 20000)
        : '读取失败：' + ((res && res.error) || '未知原因');
      pre.style.display = 'block';
    });
    bExport.addEventListener('click', async () => {
      const res = await api.invoke('skills:export', { id: it.id });
      if (res && res.ok) toast('已导出到 ' + res.path);
      else if (res && res.canceled) toast('已取消');
      else toast('导出失败：' + ((res && res.error) || '未知错误'));
    });
    bExportZip.addEventListener('click', async () => {
      const res = await api.invoke('skills:exportZip', { id: it.id });
      if (res && res.ok) toast('已导出压缩包：' + res.path + '（' + res.fileCount + ' 个文件）');
      else if (res && res.canceled) toast('已取消');
      else toast('导出失败：' + ((res && res.error) || '未知错误'));
    });
    bDel.addEventListener('click', async () => {
      if (!confirm('卸载技能「' + (it.name || it.id) + '」？目录会被删除。')) return;
      const res = await api.invoke('skills:remove', { id: it.id });
      if (res && res.ok) { toast('已卸载'); refreshSkills(); }
      else toast('卸载失败：' + ((res && res.error) || '未知错误'));
    });
    ops.appendChild(bView);
    ops.appendChild(bExport);
    ops.appendChild(bExportZip);
    ops.appendChild(bDel);
    card.appendChild(ops);
    card.appendChild(pre);
    box.appendChild(card);
  }
}
$('#btnSkillRefresh') && $('#btnSkillRefresh').addEventListener('click', refreshSkills);
$('#btnSkillOpenRoot') && $('#btnSkillOpenRoot').addEventListener('click', async () => {
  const r = await api.invoke('skills:openRoot');
  if (!r || !r.ok) toast('打开失败：' + ((r && r.error) || '未知错误'));
});
async function importSkill(file, zipped) {
  const r = await api.invoke('skills:pickAndInstall', { file, zip: !!zipped });
  if (!r || r.canceled) return;
  if (r.ok) {
    toast('已安装：' + (r.name || r.id) + ((r.missing && r.missing.length) ? '（缺依赖：' + r.missing.join('、') + '）' : ''));
    refreshSkills();
  } else if (r.exists) {
    if (confirm('已存在同名技能，覆盖安装？')) {
      const r2 = await api.invoke('skills:pickAndInstall', { file, zip: !!zipped, overwrite: true });
      if (r2 && r2.ok) { toast('已覆盖安装：' + (r2.name || r2.id)); refreshSkills(); }
      else if (r2 && !r2.canceled) toast('覆盖失败：' + ((r2 && r2.error) || '未知错误'));
    }
  } else {
    toast('安装失败：' + (r.error || '未知错误'));
  }
}
$('#btnSkillImportDir') && $('#btnSkillImportDir').addEventListener('click', () => importSkill(false));
$('#btnSkillImportZip') && $('#btnSkillImportZip').addEventListener('click', () => importSkill(false, true));
$('#btnSkillImportFile') && $('#btnSkillImportFile').addEventListener('click', () => importSkill(true));
window.__refreshSkills = refreshSkills;
try { refreshSkills(); } catch (_) {}

$('#btnSpecialTest').addEventListener('click', async () => {
  const out = $('#specialTestOut');
  if (!out) return;
  out.classList.remove('hidden');
  out.textContent = '正在按已保存设置逐个加载并推理…（每个模型测完会自动卸载）';
  const btn = $('#btnSpecialTest');
  btn.disabled = true;
  try {
    S.settings = await api.invoke('settings:save', collectSettings());
    const r = await api.invoke('aux:test', ['coder', 'vision', 'asr', 'translate', 'music']);
    const rows = (r && r.results) || [];
    out.textContent = rows.map(x => {
      if (x.skipped) return '○ ' + (x.label || x.role) + '：' + x.reason;
      if (x.ok) return '✓ ' + (x.label || x.role) + '：通过 · 端口 ' + x.port + ' · ' + x.ms + 'ms · ' + (x.reply || 'OK');
      return '✗ ' + (x.label || x.role) + '：' + (x.error || '失败');
    }).join('\n');
    for (const x of rows) {
      const cell = document.getElementById('roleHash-' + x.role);
      if (cell) cell.textContent = x.ok ? ('通过 · 端口 ' + x.port + ' · ' + x.ms + 'ms') : ('失败：' + (x.error || '未知错误'));
    }
  } catch (e) {
    out.textContent = '自检失败：' + ((e && e.message) || e);
  } finally {
    btn.disabled = false;
  }
});
$('#btnRerankTest').addEventListener('click', async () => {
  const btn = $('#btnRerankTest');
  const hint = $('#rerankHint');
  if (!btn) return;
  btn.disabled = true;
  if (hint) hint.textContent = '正在加载本地重排模型并调用 /rerank…';
  try {
    S.settings = await api.invoke('settings:save', collectSettings());
    const r = await api.invoke('models:rerankTest');
    if (r && r.ok) {
      const data = r.result || {};
      const scores = Array.isArray(data.results) ? data.results.map(x => String(x.relevance_score ?? x.score ?? '')).join(' / ') : '';
      if (hint) hint.textContent = '重排可用 · ' + r.base + (scores ? ' · 分数 ' + scores : ' · 已返回结果');
    } else if (hint) {
      hint.textContent = '重排不可用：' + ((r && r.error) || '未知错误');
    }
  } catch (e) {
    if (hint) hint.textContent = '重排不可用：' + ((e && e.message) || e);
  } finally {
    btn.disabled = false;
  }
});
$('#btnRerankStop').addEventListener('click', async () => {
  await api.invoke('models:rerankStop');
  const hint = $('#rerankHint');
  if (hint) hint.textContent = '本地重排服务已停止，检索会回退规则打分';
  toast('已停止本地重排服务');
});
$('#setThinkingMode').addEventListener('change', () => updateThinkingControls(S.thinkingProfile, S.thinkingRecommendation));
$('#setThinkingBudgetPreset').addEventListener('change', () => updateThinkingControls(S.thinkingProfile, S.thinkingRecommendation));
$('#setReasoningBudget').addEventListener('input', () => updateThinkingControls(S.thinkingProfile, S.thinkingRecommendation));
$('#setChatModel').addEventListener('change', refreshModelProfile);
$('#setRemotePreset').addEventListener('change', e => {
  const v = e.target.value;
  if (!v) return;
  const base = $('#setRemoteBase'), model = $('#setRemoteModel'), prov = $('#setProvider');
  const map = {
    deepseek: ['https://api.deepseek.com/v1', 'deepseek-chat'],
    qwen: ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-plus'],
    glm: ['https://open.bigmodel.cn/api/paas/v4', 'glm-4.6'],
    openrouter: ['https://openrouter.ai/api/v1', ''],
  };
  if (map[v]) {
    base.value = map[v][0];
    model.value = map[v][1];
    if (prov) prov.value = 'remote';
    toast('已填入预设地址；Key 需要你自己填');
  }
});
$('#btnPickApkDir').addEventListener('click', async () => {
  const dir = await api.invoke('dialog:folder');
  if (dir) $('#setApkDir').value = dir;
});
$('#btnPickJdk').addEventListener('click', async () => {
  const dir = await api.invoke('dialog:folder');
  if (dir) $('#setJdkHome').value = dir;
});
$('#btnPickSdk').addEventListener('click', async () => {
  const dir = await api.invoke('dialog:folder');
  if (dir) $('#setAndroidSdk').value = dir;
});
$('#btnPickRuntime').addEventListener('click', async () => {
  const dir = await api.invoke('dialog:folder');
  if (dir) $('#setRuntimeDir').value = dir;
});
$('#btnClearRuntime').addEventListener('click', () => {
  $('#setRuntimeDir').value = '';
  toast('已清空运行时目录，保存后按随包/环境变量自动定位');
});
$('#btnPathsDoctor').addEventListener('click', async () => {
  const out = $('#pathsDoctorOut'), hint = $('#pathsDoctorHint');
  hint.textContent = '检测中…';
  try {
    S.settings = await api.invoke('settings:save', collectSettings());
    const r = await api.invoke('paths:doctor');
    out.textContent = (r && r.output) || (r && r.error) || '没有返回结果';
    out.classList.remove('hidden');
    hint.textContent = r && r.ok ? '路径与随包资源可用' : '有关键资源缺失，见下方';
    if (r && r.data && r.data.workspace) {
      S.info = S.info || {};
      S.info.workspaceInfo = r.data.workspace;
      const wi = r.data.workspace;
      $('#setWorkspace').textContent = wi.effective;
      $('#setWorkspaceHint').textContent = wi.fallbackUsed ? '设置路径不可用，已动态回退到「' + wi.source + '」：' + wi.effective : '当前来源：' + wi.source;
    }
  } catch (e) {
    out.textContent = '检测失败：' + e.message;
    out.classList.remove('hidden');
    hint.textContent = '检测失败';
  }
});
$('#btnToolchainDoctor').addEventListener('click', async () => {
  const out = $('#toolchainDoctorOut'), hint = $('#toolchainDoctorHint');
  hint.textContent = '检测中…';
  try {
    S.settings = await api.invoke('settings:save', collectSettings());
    const r = await api.invoke('toolchain:doctor');
    out.textContent = (r && r.output) || (r && r.error) || '没有返回结果';
    out.classList.remove('hidden');
    hint.textContent = r && r.ok ? '工具链已就绪' : '工具链还有缺口，见下方';
  } catch (e) {
    out.textContent = '检测失败：' + e.message;
    out.classList.remove('hidden');
    hint.textContent = '检测失败';
  }
});
$('#btnContainerDoctor').addEventListener('click', async () => {
  const out = $('#containerDoctorOut'), hint = $('#containerDoctorHint');
  hint.textContent = '检测中…';
  try {
    S.settings = await api.invoke('settings:save', collectSettings());
    const r = await api.invoke('container:doctor');
    const lines = [];
    const found = (r && r.found) || {};
    for (const b of (found.backends || [])) {
      const name = b.name === 'wsl-docker' ? 'WSL 里的 Docker（' + b.distro + '）' : b.name;
      if (b.ready) lines.push('可用：' + name + (b.server ? '，服务版本 ' + b.server : ''));
      else if (b.installed) lines.push('装了但没跑起来：' + name + (b.error ? '（' + b.error + '）' : ''));
      else lines.push('没装：' + b.name);
    }
    if (found.wsl && found.wsl.installed) {
      lines.push('WSL 发行版：' + ((found.wsl.distros || []).join('、') || '无'));
    }
    const p = (r && r.plan) || {};
    lines.push('');
    lines.push(p.use ? '结论：可以用容器执行，后端是 ' + p.backend + '，镜像 ' + p.image : '结论：当前不能用容器执行 —— ' + (p.reason || r.error || '未知原因'));
    if (!p.use && !(r && r.found)) lines.push(String((r && r.error) || '没有返回结果'));
    out.textContent = lines.join('\n');
    out.classList.remove('hidden');
    hint.textContent = p.use ? '容器后端已就绪' : '容器后端还不能用，见下方';
  } catch (e) {
    out.textContent = '检测失败：' + e.message;
    out.classList.remove('hidden');
    hint.textContent = '检测失败';
  }
});
$('#btnAcceptance').addEventListener('click', async () => {
  const out = $('#acceptanceOut'), hint = $('#acceptanceHint');
  hint.textContent = '正在检查本机…';
  out.textContent = '';
  out.classList.remove('hidden');
  try {
    const r = await api.invoke('app:acceptance');
    if (!r || !r.ok) {
      out.textContent = (r && r.error) || '没有返回结果';
      hint.textContent = '验收没跑起来';
      return;
    }
    const lines = ['通过 ' + r.passed + '/' + r.total + ' 项', ''];
    for (const c of (r.checks || [])) lines.push((c.ok ? '✓ ' : '✗ ') + c.name + '：' + c.detail);
    if (r.file) lines.push('', '报告已写到：' + r.file);
    out.textContent = lines.join('\n');
    hint.textContent = r.passed === r.total ? '这台机器可以直接开工' : '还有 ' + (r.total - r.passed) + ' 项没过，见下方';
  } catch (e) {
    out.textContent = '验收失败：' + e.message;
    out.classList.remove('hidden');
    hint.textContent = '验收失败';
  }
});
$('#btnRenderFetchPull').addEventListener('click', async () => {
  const out = $('#renderFetchOut'), hint = $('#renderFetchHint');
  out.textContent = '';
  out.classList.remove('hidden');
  hint.textContent = '正在拉取镜像…（约 150MB，第一次要等一会）';
  const lines = [];
  const off = api.on('renderFetch:pullLog', (m) => {
    lines.push(String(m));
    out.textContent = lines.join('\n');
  });
  try {
    const r = await api.invoke('renderFetch:pull');
    if (r && r.logs && r.logs.length && !lines.length) out.textContent = r.logs.join('\n');
    if (r && r.ok) {
      hint.textContent = '镜像已就绪：' + (r.image || '');
      toast('兜底浏览器已准备好');
    } else {
      hint.textContent = (r && r.error) || '拉取失败，见下方日志';
    }
  } catch (e) {
    hint.textContent = '拉取失败：' + e.message;
  } finally {
    try { off(); } catch (_) {}
  }
});
$('#btnRenderFetchTest').addEventListener('click', async () => {
  const out = $('#renderFetchOut'), hint = $('#renderFetchHint');
  out.textContent = '';
  out.classList.remove('hidden');
  hint.textContent = '正在用兜底浏览器抓取示例页面…';
  try {
    const r = await api.invoke('renderFetch:test', 'https://quotes.toscrape.com/js/');
    if (r && r.ok) {
      const text = String(r.text || '');
      out.textContent = '地址：' + r.url + '\n耗时：' + (r.ms || 0) + ' 毫秒\n正文 ' + text.length + ' 字\n\n' + text.slice(0, 1200);
      hint.textContent = '抓到 ' + text.length + ' 字，说明兜底可用';
    } else {
      out.textContent = (r && r.error) || '抓取失败';
      hint.textContent = (r && r.error) || '抓取失败';
    }
  } catch (e) {
    hint.textContent = '试抓失败：' + e.message;
  }
});
$('#btnContainerProvision').addEventListener('click', async () => {
  const out = $('#containerProvisionOut'), hint = $('#containerProvisionHint');
  out.textContent = '';
  out.classList.remove('hidden');
  hint.textContent = '准备中…（第一次可能要几分钟；如果需要开系统功能，会弹一次授权框）';
  const lines = [];
  const off = api.on('container:provisionLog', (m) => {
    lines.push(String(m));
    out.textContent = lines.join('\n');
  });
  try {
    const r = await api.invoke('container:provision');
    if (r && r.logs && r.logs.length && !lines.length) out.textContent = r.logs.join('\n');
    if (r && r.ok) {
      hint.textContent = '容器环境已就绪：' + r.backend + '，镜像 ' + r.image;
      toast('容器环境已准备好');
      S.settings = await api.invoke('settings:get');
      if ($('#setContainerImage')) $('#setContainerImage').value = r.image;
    } else if (r && r.needReboot) {
      hint.textContent = '系统功能已开启，需要重启电脑一次，重启后再点这个按钮';
      toast('已开启系统功能，请重启后再点一次');
    } else if (r && r.needAdmin) {
      hint.textContent = '需要管理员权限（弹窗里点“是”），或手动用管理员身份运行本程序后再试';
    } else {
      hint.textContent = (r && r.error) || '准备失败，见下方日志';
    }
  } catch (e) {
    hint.textContent = '准备失败：' + e.message;
  } finally {
    try { off(); } catch (_) {}
  }
});
$('#btnAddModelDir').addEventListener('click', async () => {
  S.settings = await api.invoke('models:addDir');
  renderModelDirs(); refreshModels();
  if (S.settings.modelDirs && S.settings.modelDirs.length) toast('已添加目录');
});
$('#btnAddModelFile').addEventListener('click', async () => {
  const before = (S.settings.modelDirs || []).length;
  S.settings = await api.invoke('models:addFile');
  renderModelDirs(); await refreshModels();
  toast((S.settings.modelDirs || []).length > before ? '已添加模型文件' : '未选择文件');
});
$('#btnSpecialAddFile').addEventListener('click', async () => {
  const before = (S.settings.modelDirs || []).length;
  S.settings = await api.invoke('models:addFile');
  renderModelDirs(); await refreshModels();
  toast((S.settings.modelDirs || []).length > before ? '已添加模型文件，可在下拉中选择' : '未选择文件');
});
$('#btnImageLocalBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'image');
  if (!file) return toast('未选择模型文件');
  const sel = $('#setImageLocalModel');
  let opt = Array.from(sel.options).find(o => o.value === file);
  if (!opt) {
    opt = document.createElement('option');
    opt.value = file; opt.textContent = file.split(/[\\/]/).pop();
    sel.appendChild(opt);
  }
  sel.value = file;
  S.settings.imageLocalModel = file;
  await refreshDiffusionModels();
  toast('已选择本地扩散模型');
});
$('#btnImageLocalLlmBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'audio');
  if (!file) return toast('未选择文本编码器');
  $('#setImageLocalLlm').value = file;
  toast('已选择文本编码器');
});
$('#btnImageLocalVaeBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'image');
  if (!file) return toast('未选择 VAE');
  $('#setImageLocalVae').value = file;
  toast('已选择 VAE');
});
$('#btnVideoLocalModelBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'image');
  if (!file) return toast('未选择视频扩散模型');
  $('#setVideoLocalModel').value = file;
  toast('已选择视频扩散模型');
});
$('#btnVideoLocalVaeBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'image');
  if (!file) return toast('未选择视频 VAE');
  $('#setVideoLocalVae').value = file;
  toast('已选择视频 VAE');
});
$('#btnVideoLocalTextBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'model');
  if (!file) return toast('未选择文本编码器');
  $('#setVideoLocalTextEncoder').value = file;
  toast('已选择文本编码器');
});
$('#setImageLocalAutoSize').addEventListener('change', syncImageAutoSize);
$('#setImageLocalFamily').addEventListener('change', () => {
  const z = $('#setImageLocalFamily').value === 'z-image';
  if (z) {
    if (Number($('#setImageLocalSteps').value) === 20) $('#setImageLocalSteps').value = 8;
    $('#setImageLocalAutoSize').checked = true;
    syncImageAutoSize();
    toast('已切到 Z-Image：8 步、自动分辨率，需选 Qwen3-4B 文本编码器和 ae VAE');
  } else {
    if (Number($('#setImageLocalSteps').value) === 8) $('#setImageLocalSteps').value = 20;
    toast('已切到 SD 1.5 / SDXL：中文提示词会先翻译成英文');
  }
});
$('#btnMusicLocalBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'audio');
  if (!file) return toast('未选择音乐模型');
  const sel = $('#setMusicLocalModel');
  let opt = Array.from(sel.options).find(o => o.value === file);
  if (!opt) {
    opt = document.createElement('option');
    opt.value = file; opt.textContent = file.split(/[\\/]/).pop();
    sel.appendChild(opt);
  }
  sel.value = file;
  S.settings.musicLocalModel = file;
  await refreshAudioModels();
  toast('已选择本地音乐模型');
});
$('#btnAsrLocalBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'audio');
  if (!file) return toast('未选择语音识别模型');
  $('#setAsrLocalModel').value = file;
  S.settings.asrLocalModel = file;
  toast('已选择本地语音识别模型');
});
$('#btnTtsLocalBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'audio');
  if (!file) return toast('未选择语音合成模型');
  $('#setTtsLocalModel').value = file;
  S.settings.ttsLocalModel = file;
  toast('已选择本地语音合成模型');
});
$('#btnTtsRefBrowse').addEventListener('click', async () => {
  const file = await api.invoke('dialog:pickFile', 'audio');
  if (!file) return toast('未选择参考音频');
  $('#setTtsLocalRefAudio').value = file;
  S.settings.ttsLocalRefAudio = file;
  toast('已选择参考音频');
});
$('#btnMusicGenDir').addEventListener('click', async () => {
  const dir = await api.invoke('dialog:pickDir');
  if (!dir) return toast('未选择模型目录');
  $('#setMusicGenModelDir').value = dir;
  S.settings.musicGenModelDir = dir;
  await refreshAudioModels();
  toast('已选择 MusicGen 模型目录');
});
$('#btnSpecialAddDir').addEventListener('click', async () => {
  S.settings = await api.invoke('models:addDir');
  renderModelDirs(); await refreshModels();
  toast(S.settings.modelDirs && S.settings.modelDirs.length ? '已添加模型目录' : '未选择目录');
});
$('#btnLoadModel').addEventListener('click', async () => {
  const patch = collectSettings();
  S.settings = await api.invoke('settings:save', patch);
  const r = await api.invoke('models:start');
  if (r && r.ok) {
    $('#modelDot').className = 'dot ready';
    $('#modelPillText').textContent = '模型已加载';
    $('#modelStatus').textContent = '端口 ' + r.port + (r.nCtx ? ' · 上下文 ' + r.nCtx : '');
    $('#statusModel').textContent = '模型已加载';
    $('#statusDot').className = 'dot ready';
    $('#statusPort').textContent = '端口 ' + r.port;
    $('#statusCtx').textContent = 'ctx ' + (r.nCtx || 0);
    toast('模型已加载');
  } else {
    $('#modelStatus').textContent = (r && r.error) || '加载失败';
    toast((r && r.error) || '加载失败', true);
  }
});
$('#btnUnloadModel').addEventListener('click', async () => {
  await api.invoke('models:stop');
  $('#modelPillText').textContent = '模型未加载';
  $('#modelDot').className = 'dot';
  $('#modelStatus').textContent = '已卸载';
  $('#statusModel').textContent = '模型未加载';
  $('#statusDot').className = 'dot';
  $('#statusPort').textContent = '端口 —';
});
$('#btnChangeWorkspace').addEventListener('click', async () => {
  const r = await api.invoke('workspace:set');
  if (r && r.ok) { S.settings.workspace = r.root; $('#setWorkspace').textContent = r.root; $('#statusWs').textContent = '工作区 ' + r.root; Workspace.loadTree(); toast('工作区已切换'); }
});
$('#btnCheck').addEventListener('click', async () => {
  const out = $('#checkOut');
  out.textContent = '检测中…（会真实访问检索通道，可能需要十几秒）';
  const r = await api.invoke('check:run');
  out.textContent = (r || []).map(x => (x.ok ? '✅ ' : '❌ ') + x.name + '：' + x.detail).join('\n');
  $('#checkHint').textContent = (r || []).every(x => x.ok) ? '全部通过' : '有项目需要处理';
});
$('#btnResearchHealth').addEventListener('click', async () => {
  const out = $('#checkOut');
  out.textContent = '正在逐路检测…';
  const q = 'llama.cpp';
  const r = await api.invoke('research:health', q);
  const h = (r && r.health) || [];
  out.textContent = (r && r.error) ? r.error : h.map(x => (x.ok ? '✅ ' : '❌ ') + x.name + '：' + (x.ok ? x.count + ' 条 · ' + x.ms + 'ms · ' + (x.sample || '') : (x.error || '不可用') + ' · ' + x.ms + 'ms')).join('\n');
  $('#checkHint').textContent = h.filter(x => x.ok).length + ' 路可用';
});
$('#btnOpenData').addEventListener('click', () => api.invoke('app:openPath', S.info.data));
$('#btnLogs').addEventListener('click', () => api.invoke('app:openPath', S.info.data + '\\logs'));
$('#btnBackup').addEventListener('click', async () => {
  const r = await api.invoke('backup:export');
  if (r && r.ok) toast('备份完成：' + r.path + (r.includeWorkspace ? '（含工作区）' : ''));
  else if (r && !r.canceled && r.error) toast(r.error, true);
});
$('#btnRestore').addEventListener('click', async () => {
  if (!(await confirmBox('导入备份会覆盖当前设置、会话和知识库，模型路径会保留本机设置。继续？'))) return;
  const r = await api.invoke('backup:import');
  if (r && r.ok) { toast('备份已导入，正在刷新…'); setTimeout(() => location.reload(), 500); }
  else if (r && !r.canceled && r.error) toast(r.error, true);
});
$('#setLocalApi').addEventListener('change', async e => {
  if (e.target.checked) { const r = await api.invoke('localapi:start'); $('#apiHint').textContent = r.ok ? '端口 ' + r.port : '启动失败'; }
  else { await api.invoke('localapi:stop'); $('#apiHint').textContent = ''; }
});

// 知识库 / 工作区 / 浏览器已迁到 renderer/modules，由 app.js 注入依赖并绑定事件。

// ---------------------------------------------------------------- 启动

async function init() {
  S.info = await api.invoke('app:info');
  S.settings = S.info.settings;
  Knowledge.bind();
  Workspace.bind();
  BrowserPanel.bind();
  EnginePanel.bind();
  ModelRoles.bind();
  // 允许代码执行时默认开启工具，避免用户以为“改文件”能用却实际没开；用户仍可手动关闭。
  if (S.settings && S.settings.allowCodeExec !== false) $('#chipAgent').classList.add('on');
  fillSettings();
  refreshModels();
  ModelLibrary.bind();
  const imp = $('#btnModelLibImportKnown');
  if (imp) imp.addEventListener('click', async () => {
    const r = await api.invoke('models:importKnown');
    if (r && r.ok) {
      S.settings = await api.invoke('settings:get');
      renderModelDirs(); await refreshModels();
      toast('已导入本机模型目录：' + ((r.dirs && r.dirs[0]) || ''));
    } else toast((r && r.error) || '没有找到可导入的模型目录', true);
  });
  const openDir = $('#btnOpenModelDir');
  if (openDir) openDir.addEventListener('click', async () => {
    const r = await api.invoke('models:openDir');
    if (!r || !r.ok) toast((r && r.error) || '打开目录失败', true);
  });
  const catRefresh = $('#btnCatalogRefresh');
  if (catRefresh) catRefresh.addEventListener('click', async () => {
    catRefresh.disabled = true;
    try {
      S.settings = await api.invoke('settings:save', collectSettings());
      await ModelLibrary.refresh(true);
      const hint = $('#saveHint');
      if (hint) {
        hint.classList.remove('dirty');
        hint.textContent = '已保存 · ' + new Date().toLocaleTimeString('zh-CN');
      }
      toast('远程目录已刷新');
    } catch (err) {
      toast('远程目录刷新失败：' + err.message, true);
    } finally {
      catRefresh.disabled = false;
    }
  });
  const idx = await api.invoke('sessions:list');
  if (idx && idx.items && idx.items.length) {
    const id = idx.cur || idx.items[0].id;
    await loadSession(id);
  } else {
    const r = await api.invoke('sessions:new');
    S.sessionId = r.id;
    renderWelcome();
  }
  $('#welcomeSub') && ($('#welcomeSub').textContent = S.settings.chatModel ? '模型已选：' + S.settings.chatModel.split(/[\\/]/).pop() + '。直接说需求，或点下面的快捷入口。' : '先在「设置 → 模型」里选一个 GGUF 文件，然后直接说需求。');
  if (S.settings.chatModel) {
    $('#modelPillText').textContent = '模型已选择 · 未加载';
    $('#modelDot').className = 'dot';
  }
  $('#statusModel').textContent = $('#modelPillText').textContent;
  $('#statusWs').textContent = '工作区 ' + (S.settings.workspace || '—');
  $('#statusCtx').textContent = 'ctx —';
  $('#statusPort').textContent = '端口 —';
  try {
    const ms = await api.invoke('models:status');
    if (ms && ms.chat && ms.chat.alive) {
      $('#modelPillText').textContent = '模型已加载';
      $('#modelDot').className = 'dot ready';
      $('#statusModel').textContent = '模型已加载';
      $('#statusDot').className = 'dot ready';
      $('#statusPort').textContent = '端口 ' + ms.chat.port;
      $('#statusCtx').textContent = 'ctx ' + (ms.chat.nCtx || 0);
    }
  } catch (_) {}
  refreshSessionSidebar();
  setInterval(async () => {
    const st = await api.invoke('browser:stats');
    $('#browserBlocked').textContent = st ? `已拦 ${st.blocked} 次 / ${st.rules} 条规则` : '';
  }, 3000);
  if (S.settings.autoStart && S.settings.chatModel && S.settings.provider !== 'remote') {
    // 先让窗口渲染完成，再把耗时的模型加载放到后台，避免启动像卡住
    setTimeout(() => { api.invoke('models:start').catch(() => {}); }, 6000);
  }
}

// 领域模块只拿显式依赖，不直接读 app.js 的全局状态；这样拆出去后仍能单独测。
const Knowledge = createKnowledgePanel({ api, $, esc, toast, confirmBox, askText });
const Workspace = createWorkspacePanel({
  state: S,
  api, $, $$, esc, toast, askText, confirmBox, sizeText,
  getEditorText, setEditorText, focusEditor,
  getSettings: () => S.settings || {},
  onAsk: text => {
    switchView('chat');
    $('#input').value = text;
    autoGrow();
    send().catch(err => toast('发送失败：' + err.message, true));
  },
});
const BrowserPanel = createBrowserPanel({ api, $, getSettings: () => S.settings || {} });
const ModelRoles = createModelRolesPanel({
  api, $, esc, toast, state: S,
  collectSettings,
  onSettingsApplied: async () => {
    fillSettings();
    await refreshModels();
  },
});
const EnginePanel = createEnginePanel({
  api, $, esc, toast, baseName, state: S,
  onSettingsChanged: (saved, provider) => {
    S.settings = saved;
    const prov = $('#setProvider');
    if (prov) prov.value = provider;
  },
  onRuntimeSettings: settings => {
    S.settings = settings;
    const dir = $('#setRuntimeDir');
    if (dir) dir.value = settings.runtimeDir || '';
  },
  refreshRoleMatrix: (...args) => ModelRoles.refreshRoleMatrix(...args),
});
const ModelLibrary = createModelLibraryPanel({
  api, $, esc, toast, sizeText,
  onUsePack: useModelPack,
  onUseNearby: useNearbyModel,
  onDownloaded: async () => {
    S.settings = await api.invoke('settings:get');
    refreshModels();
  },
});

window.addEventListener('error', e => { toast(e.message, true); });
document.addEventListener('click', e => {
  const a = e.target && e.target.closest ? e.target.closest('a[href^="http"]') : null;
  if (!a) return;
  e.preventDefault();
  api.invoke('app:openExternal', a.href).catch(() => {});
});
window.addEventListener('DOMContentLoaded', init);

