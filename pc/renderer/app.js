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
const { send, newChat, clearChat, renderWelcome, retryMessage, handleEvent, stopStreaming } = ChatFlow;
api.on('chat:event', handleEvent);

// 首次自动体检发现随程序的运行时缺件：当场说清楚缺什么、去哪补，别等用某个功能才莫名报错。
// 只有“必需件”缺失才算故障要红字提醒；可选增强工具缺了不影响基本使用，用普通提示，免得用户以为程序坏了。
api.on('env:need', info => {
  const names = (info && Array.isArray(info.names) ? info.names : []).slice(0, 6);
  if (!names.length) return;
  const must = (info && Array.isArray(info.blocking) ? info.blocking : []);
  const box = $('#envCheckBox');
  if (must.length) {
    toast('首次体检发现必需件缺失：' + must.join('、') + '。相关功能会报错，请到「设置 → 运行与执行 → 环境自检」点「一键补齐」。', true);
    if (box) box.textContent = '× 首次体检发现必需件缺失：' + must.join('、') + '\n点上面的「立即自检」看每一项的影响和补法，再点「一键补齐」。';
  } else {
    toast('首次体检通过：核心运行时都在。另有 ' + names.length + ' 个可选增强工具没装（' + names.join('、') + '），不影响基本使用，需要就到「设置 → 环境自检」点一键补齐。');
    if (box) box.textContent = '✓ 首次体检：核心运行时都在。可选增强工具缺 ' + names.length + ' 项：' + names.join('、') + '\n不影响基本使用；需要就点上面的「一键补齐」。';
  }
});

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
    // 上次自动体检如果有缺件，进设置页就能看到结论，不用再点一次。
    const miss = (S.settings && Array.isArray(S.settings.envMissing)) ? S.settings.envMissing : [];
    const mustMiss = (S.settings && Array.isArray(S.settings.envBlocking)) ? S.settings.envBlocking : [];
    const box = $('#envCheckBox');
    if (box && !String(box.textContent || '').trim() && (miss.length || mustMiss.length)) {
      let when = '';
      try { when = new Date(Number(S.settings.envCheckedAt) || 0).toLocaleString('zh-CN'); } catch (_) {}
      if (mustMiss.length) {
        box.textContent = '× 上次体检' + (when ? '（' + when + '）' : '') + '：必需件缺失 ' + mustMiss.length + ' 项：' + mustMiss.join('、')
          + '\n点上面的「立即自检」看每一项的影响和补法，再点「一键补齐」。';
      } else {
        box.textContent = '✓ 上次体检' + (when ? '（' + when + '）' : '') + '：核心运行时都在，可选增强工具缺 ' + miss.length + ' 项：' + miss.join('、')
          + '\n不影响基本使用；需要就点上面的「一键补齐」。';
      }
    }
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
$('#btnStop').addEventListener('click', () => {
  const id = S.streamId;
  if (!id) return;
  // 先复位界面再发中止信号：后端可能正卡在原生审批框上，信号要等框关掉才生效，
  // 界面不能陪着一起挂着“生成中”。复位会把 streamId 清掉，所以先存下来。
  try { stopStreaming(); } catch (_) {}
  api.send('chat:abort', id);
});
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
      + (it.interrupted ? '（未收尾）' : (it.pending ? '（进行中）' : ''))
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
      det.textContent = '请求总耗时 ' + fmtMs(r.wallMs)
        + (r.interrupted ? '（未收尾，按最后一次活动算）' : (r.pending ? '（进行中）' : ''))
        + ' · 工具合计 ' + fmtMs(r.toolsMs) + ' · 失败 ' + (r.fails || 0) + '\n'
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
  // “默认开启知识库”以前只存不用，开界面时要把知识库开关按设置摆好。
  if (S.settings) $('#chipKb').classList.toggle('on', !!S.settings.useKb);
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

// 下面三个函数会被界面启动时的面板创建直接用到，必须留在主脚本里，不能放到后面才加载的文件中。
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

function sizeText(n) {
  if (!n) return '';
  if (n < 1000) return n + ' B';
  if (n < 1000 ** 2) return (n / 1000).toFixed(1) + ' KB';
  if (n < 1000 ** 3) return (n / 1000 ** 2).toFixed(1) + ' MB';
  return (n / 1000 ** 3).toFixed(2) + ' GB';
}

// 领域模块只拿显式依赖，不直接读 app.js 的全局状态；这样拆出去后仍能单独测。
const Knowledge = createKnowledgePanel({ api, $, esc, toast, confirmBox, askText, state: S });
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

