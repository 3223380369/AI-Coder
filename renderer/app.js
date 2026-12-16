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
  browserTabs: [],
  activeTab: null,
  treeRoot: '',
  currentSources: [],
  pendingPrompt: null,
  pendingConfirm: null,
  catalog: null,
  downloads: {},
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

function openModal(id) { $('#' + id).classList.remove('hidden'); }
function closeModal(id) { $('#' + id).classList.add('hidden'); }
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
    { icon: '⟳', name: '刷新资源管理器', hint: '', run: loadTree },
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
  if (name === 'code' && !S.treeRoot) loadTree();
  if (name === 'settings') { fillSettings(); refreshModels(); }
  if (name === 'browser' && S.browserTabs.length === 0) createBrowserTab(__dirnameHome());
  if (name === 'chat') refreshSessionSidebar();
  const labels = { chat: '对话 · 本地推理', code: S.editorFile || '资源管理器', browser: '内置浏览器', settings: '设置' };
  $('#tabPath').textContent = labels[name] || '';
}
$$('.nav-btn, .view-tab').forEach(b => b.addEventListener('click', () => switchView(b.dataset.view)));

function __dirnameHome() {
  return 'file://' + location.pathname.replace(/[^/\\]+$/, 'browser-home.html');
}

// ---------------------------------------------------------------- Markdown

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function cleanForDisplay(s) {
  const blocks = [];
  let src = String(s || '').replace(/```[\s\S]*?```/g, block => { blocks.push(block); return '\u0000CB' + (blocks.length - 1) + '\u0000'; });
  src = src
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '')
    .replace(/<\|tool_call_start\|>[\s\S]*?<\|tool_call_end\|>/gi, '')
    .replace(/<tool_code>[\s\S]*?<\/tool_code>/gi, '')
    .replace(/\[(?:K)?编号\]/g, '')
    .replace(/【(?:来源[:：]?\s*)?编号】/g, '')
    .replace(/（(?:来源[:：]?\s*)?编号）/g, '')
    .replace(/来源[:：]?\s*编号(?=[。！？；\n]|$)/g, '')
    .replace(/(?<=[。！？；])\s*编号(?=[。！？；\n]|$)/g, '')
    .replace(/\n\s*编号\s*(?=\n|$)/g, '\n');
  return src.replace(/\u0000CB(\d+)\u0000/g, (_, i) => blocks[Number(i)]);
}
function inline(s) {
  return s
    .replace(/`([^`\n]+)`/g, (_, c) => '<code>' + c + '</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\[(\d{1,2})\]/g, '<span class="cite" data-cite="$1">[$1]</span>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>');
}
function md(text) {
  let src = String(text || '');
  const blocks = [];
  src = src.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push('<pre><code>' + esc(code.replace(/\n$/, '')) + '</code></pre>');
    return '\u0000B' + (blocks.length - 1) + '\u0000';
  });
  src = esc(src);
  src = src.replace(/^#### (.+)$/gm, '<h4>$1</h4>').replace(/^### (.+)$/gm, '<h3>$1</h3>').replace(/^## (.+)$/gm, '<h2>$1</h2>').replace(/^# (.+)$/gm, '<h1>$1</h1>');
  src = src.replace(/^\s*[-*] (.+)$/gm, '<li>$1</li>');
  src = src.replace(/(<li>[\s\S]*?<\/li>)/g, '<ul>$1</ul>').replace(/<\/ul>\s*<ul>/g, '');
  src = src.replace(/^\s*(\d+)\. (.+)$/gm, '<li>$2</li>');
  src = src.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');
  src = src.split(/\n{2,}/).map(p => {
    if (/^\s*<(h\d|ul|pre|blockquote)/.test(p)) return p;
    return '<p>' + p.replace(/\n/g, '<br>') + '</p>';
  }).join('\n');
  src = inline(src);
  src = src.replace(/\u0000B(\d+)\u0000/g, (_, i) => blocks[Number(i)] || '');
  return src;
}

// ---------------------------------------------------------------- 对话

function renderKbSources(list, bub) {
  if (!list || !list.length || !bub) return;
  const box = document.createElement('div');
  box.className = 'sources kb-sources';
  box.innerHTML = list.map(k => {
    const source = k.source ? `<span>${esc(k.source)}</span>` : '';
    return `<div class="src" title="${esc(k.snippet || '')}"><b>[${esc(k.n || 'K')}]</b> ${esc(k.title || '未命名资料')} ${source}</div>`;
  }).join('');
  bub.appendChild(box);
}

// 工具真实产出的图片/视频/音频直接显示在对话里，避免用户只看到一行路径。
function renderToolMedia(bub, files, toolName) {
  if (!bub || !Array.isArray(files) || !files.length) return;
  const root = (S.settings && S.settings.workspace) || (S.info && S.info.workspace) || S.treeRoot || '';
  const imgs = [];
  const vids = [];
  const auds = [];
  for (const f of files) {
    const raw = String(f || '').trim();
    if (!raw) continue;
    const ext = (raw.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
    const abs = /^[A-Za-z]:[\\/]/.test(raw) || /^\//.test(raw) ? raw : (root ? root.replace(/[\\/]+$/, '') + '/' + raw : raw);
    const url = 'file:///' + encodeURI(abs.replace(/\\/g, '/')).replace(/#/g, '%23');
    if (/^(png|jpe?g|webp|gif|svg)$/i.test(ext)) imgs.push({ url, raw });
    else if (/^(mp4|webm|mov|mkv|avi)$/i.test(ext)) vids.push({ url, raw });
    else if (/^(mp3|wav|m4a|ogg|flac|aac)$/i.test(ext)) auds.push({ url, raw });
  }
  if (!imgs.length && !vids.length && !auds.length) return;
  const box = document.createElement('div');
  box.className = 'tool-media';
  if (toolName) {
    const cap = document.createElement('div');
    cap.className = 'tool-media-cap';
    cap.textContent = toolName + ' 产物';
    box.appendChild(cap);
  }
  imgs.slice(0, 4).forEach(x => {
    const img = document.createElement('img');
    img.src = x.url;
    img.alt = x.raw;
    img.loading = 'lazy';
    img.onerror = () => { img.replaceWith(Object.assign(document.createElement('div'), { className: 'tool-media-err', textContent: '无法预览：' + x.raw })); };
    box.appendChild(img);
  });
  vids.slice(0, 2).forEach(x => {
    const v = document.createElement('video');
    v.src = x.url; v.controls = true; v.preload = 'metadata';
    box.appendChild(v);
  });
  auds.slice(0, 2).forEach(x => {
    const au = document.createElement('audio');
    au.src = x.url; au.controls = true; au.preload = 'metadata';
    box.appendChild(au);
  });
  bub.appendChild(box);
}

function ensureToolChip(a, t) {
  if (!a || !a.el || !a.el.bub || !t) return null;
  const id = String(t.id || '');
  let chip = Array.from(a.el.bub.querySelectorAll('.tool-chip')).find(x => id ? x.dataset.call === id : x.dataset.tool === t.name);
  if (!chip) {
    chip = document.createElement('div');
    chip.className = 'tool-chip';
    if (id) chip.dataset.call = id;
    chip.dataset.tool = t.name || '工具';
    a.el.bub.insertBefore(chip, a.el.body);
  }
  chip.className = 'tool-chip' + (t.result ? (t.result.ok ? '' : ' fail') : ' pending');
  chip.textContent = '🔧 ' + (t.name || '工具') + (t.result ? (t.result.ok ? ' · 完成' : ' · 失败') : ' · 执行中');
  attachToolDetail(chip, t);
  return chip;
}

function attachToolDetail(chip, t) {
  if (!chip) return;
  chip._tool = t || chip._tool;
  if (chip.dataset.detailBound) return;
  chip.dataset.detailBound = '1';
  chip.title = '点击查看参数和真实输出';
  chip.addEventListener('click', () => {
    const data = chip._tool || t || {};
    let box = chip.nextElementSibling;
    if (box && box.classList.contains('tool-detail')) { box.remove(); return; }
    box = document.createElement('pre');
    box.className = 'tool-detail';
    const args = data.args ? Object.assign({}, data.args) : {};
    delete args.tool;
    const out = data.result && typeof data.result.output === 'string' ? data.result.output : '（还没有结果）';
    box.textContent = '参数：' + JSON.stringify(args, null, 2) + '\n\n输出：\n' + out.slice(0, 2000) + (out.length > 2000 ? '\n…（已截断）' : '');
    chip.parentNode.insertBefore(box, chip.nextSibling);
  });
}

function addMessage(role, text, opts) {
  const o = opts || {};
  const wrap = document.createElement('div');
  wrap.className = 'msg ' + role;
  wrap.dataset.role = role;
  const av = document.createElement('div');
  av.className = 'avatar';
  av.textContent = role === 'user' ? '你' : '⌘';
  const bub = document.createElement('div');
  bub.className = 'bubble';
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.textContent = (role === 'user' ? '你' : 'AI 码匠') + ' · ' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const body = document.createElement('div');
  body.className = 'text';
  body.innerHTML = role === 'user' ? esc(text).replace(/\n/g, '<br>') : md(cleanForDisplay(text));
  bub.appendChild(meta);
  bub.appendChild(body);
  if (o.sources && o.sources.length) {
    const src = document.createElement('div');
    src.className = 'sources';
    src.innerHTML = o.sources.map((s, i) => `<div class="src"><b>[${i + 1}]</b> <a href="${esc(s.url)}" target="_blank">${esc(s.title)}</a> <span>${esc(s.url)}</span></div>`).join('');
    bub.appendChild(src);
  }
  if (o.kb && o.kb.length) renderKbSources(o.kb, bub);
  if (Array.isArray(o.tools) && o.tools.length) {
    for (const t of o.tools) {
      const chip = document.createElement('div');
      chip.className = 'tool-chip';
      chip.textContent = '🔧 ' + (t && t.name ? t.name : '工具') + (t && t.result ? (t.result.ok ? ' · 完成' : ' · 失败') : '');
      attachToolDetail(chip, t);
      bub.insertBefore(chip, body);
      if (t && t.result && t.result.ok && Array.isArray(t.result.files) && t.result.files.length) renderToolMedia(bub, t.result.files, t.name);
    }
  }
  if (role === 'assistant') {
    const acts = document.createElement('div');
    acts.className = 'actions';
    acts.innerHTML = '<button data-act="copy">复制</button><button data-act="speak">朗读</button><button data-act="retry">重试</button>';
    acts.addEventListener('click', async e => {
      const a = e.target.dataset.act;
      if (!a) return;
      const t = body.innerText;
      if (a === 'copy') { navigator.clipboard.writeText(t); toast('已复制'); }
      if (a === 'speak') speak(t);
      if (a === 'retry') retryMessage(wrap);
    });
    bub.appendChild(acts);
  }
  wrap.appendChild(av);
  wrap.appendChild(bub);
  $('#messages').appendChild(wrap);
  if (!o.noStore) S.messages.push({ role, text: String(text || ''), sources: o.sources || [], kb: o.kb || [], tools: o.tools || [] });
  scrollBottom();
  return { wrap, body, bub };
}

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

async function speak(text) {
  if (!S.settings || !S.settings.tts) { toast('先在设置里打开语音朗读'); return; }
  const r = await api.invoke('tts:speak', { text: text.slice(0, 3000) });
  if (r && r.ok) { $('#ttsAudio').src = r.data; $('#ttsAudio').play(); }
  else toast((r && r.error) || '朗读失败', true);
}

function clearChat() {
  $('#messages').innerHTML = '';
  S.messages = [];
}

function renderWelcome() {
  $('#messages').innerHTML = `
    <div class="welcome" id="welcome">
      <div class="welcome-kicker">LOCAL WORKSPACE</div>
      <div class="welcome-title">今天想做什么？</div>
      <div class="welcome-sub" id="welcomeSub">${S.settings && S.settings.chatModel ? '模型已选：' + esc(S.settings.chatModel.split(/[\\/]/).pop()) + '。直接说需求，或点下面的快捷入口。' : '选择一个模型，然后直接说需求。文件可读可写，联网前会明确提示。'}</div>
      <div class="quick-row">
        <button class="quick" data-prompt="联网查一下今天最新的 AI 编程工具动态，并给出来源"><span class="quick-t">查最新资料</span><span class="quick-d">多路联网检索并核对来源</span></button>
        <button class="quick" data-prompt="看一下我的工作区代码结构，告诉我主要文件是做什么的"><span class="quick-t">读懂我的代码</span><span class="quick-d">扫描目录、生成项目地图</span></button>
        <button class="quick" data-prompt="帮我在工作区写一个新文件，并说明用途"><span class="quick-t">新建一个文件</span><span class="quick-d">直接写入工作区并说明用途</span></button>
        <button class="quick" data-prompt="解释下面这段报错，并给出修复步骤："><span class="quick-t">解释报错</span><span class="quick-d">定位原因并给出修复步骤</span></button>
      </div>
    </div>`;
  $$('.quick').forEach(b => b.addEventListener('click', () => { $('#input').value = b.dataset.prompt; $('#input').focus(); autoGrow(); }));
}

async function newChat() {
  if (S.streaming) { toast('正在生成，先停止'); return; }
  const r = await api.invoke('sessions:new');
  S.sessionId = r.id;
  clearChat();
  renderWelcome();
  S.currentSources = [];
  $('#chatTitle').textContent = '新对话';
  refreshSessionSidebar();
  toast('已开启新对话');
}

function repairSession(messages) {
  return (messages || []).map(m => {
    if (!m || m.role !== 'assistant') return m;
    const tools = Array.isArray(m.tools) ? m.tools : [];
    const map = new Map();
    for (const t of tools) {
      if (!t) continue;
      const key = String(t.id || ((t.name || '') + '|' + JSON.stringify(t.args || {})));
      const old = map.get(key);
      if (!old) map.set(key, t);
      else if (!old.result && t.result) map.set(key, t);
    }
    const fixed = Array.from(map.values());
    let text = String(m.text || m.content || '');
    if (!text.trim() && fixed.length) {
      const last = [...fixed].reverse().find(t => t.result && t.result.ok);
      if (last) text = String(last.result.output || '');
    }
    return Object.assign({}, m, { text, tools: fixed });
  });
}

async function loadSession(id) {
  const msgs = repairSession(await api.invoke('sessions:get', id));
  S.sessionId = id;
  S.messages = [];
  clearChat();
  if (!msgs || !msgs.length) { renderWelcome(); $('#chatTitle').textContent = '新对话'; refreshSessionSidebar(); return; }
  let lastWrap = null;
  let lastBody = null;
  let lastRole = '';
  for (const m of msgs) {
    if (m.role === 'system') continue;
    const el = addMessage(m.role, m.text || m.content || '', { sources: m.sources || [], kb: m.kb || [], tools: m.tools || [], noStore: true });
    lastWrap = el.wrap;
    lastBody = el.body;
    lastRole = m.role;
    S.messages.push({ role: m.role, text: m.text || m.content || '', sources: m.sources || [], kb: m.kb || [], tools: m.tools || [] });
  }
  const first = msgs.find(m => m.role === 'user');
  $('#chatTitle').textContent = (first && (first.text || first.content) || '对话').slice(0, 48);
  // 打开历史会话时，长回答同样先显示结论开头；短会话仍贴底。
  if (lastRole === 'assistant' && lastBody && lastBody.scrollHeight > $('#messages').clientHeight * 0.5) lastBody.scrollIntoView({ block: 'start' });
  else $('#messages').scrollTop = $('#messages').scrollHeight;
  refreshSessionSidebar();
}

async function refreshHistory() {
  const r = await api.invoke('sessions:list');
  const list = $('#historyList');
  list.innerHTML = '';
  const items = r.items || [];
  if (!items.length) list.innerHTML = '<div class="muted" style="padding:14px">还没有历史对话</div>';
  for (const it of items) {
    const el = document.createElement('div');
    el.className = 'history-item';
    el.innerHTML = `<div class="h-title">${esc(it.title || '新对话')}</div><div class="h-meta">${it.count || 0} 条 · ${new Date(it.ts || 0).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</div><button class="h-act" data-act="rename" title="重命名">改</button><button class="h-act" data-act="export" title="导出">导出</button><button class="h-del" title="删除">删</button>`;
    el.addEventListener('click', async e => {
      const act = e.target.dataset && e.target.dataset.act;
      if (act === 'rename') {
        e.stopPropagation();
        const title = await askText('重命名对话', '输入新的标题（会自动锁定，不再被首条消息覆盖）', it.title || '');
        if (!title) return;
        const r = await api.invoke('sessions:rename', { id: it.id, title });
        if (r && r.ok) { refreshHistory(); toast('已重命名'); } else toast((r && r.error) || '重命名失败', true);
        return;
      }
      if (act === 'export') {
        e.stopPropagation();
        const r = await api.invoke('sessions:export', it.id);
        if (r && r.ok) toast('已导出：' + r.path); else if (r && !r.canceled) toast((r && r.error) || '导出失败', true);
        return;
      }
      if (e.target.classList.contains('h-del')) return;
      closeModal('historyModal'); loadSession(it.id);
    });
    el.querySelector('.h-del').addEventListener('click', async e => {
      e.stopPropagation();
      if (!(await confirmBox('删除「' + (it.title || '新对话') + '」？会先放进回收站，可恢复。'))) return;
      await api.invoke('sessions:delete', it.id);
      if (S.sessionId === it.id) { S.sessionId = ''; clearChat(); renderWelcome(); }
      refreshHistory();
    });
    list.appendChild(el);
  }
  $('#trashList').innerHTML = '';
  refreshSessionSidebar();
}

async function refreshSessionSidebar() {
  const box = $('#sessionList');
  if (!box) return;
  const r = await api.invoke('sessions:list');
  const items = (r && r.items) || [];
  box.innerHTML = '';
  if (!items.length) {
    box.innerHTML = '<div class="side-empty">还没有会话。<br>新建一个，或直接发消息。</div>';
    return;
  }
  for (const it of items) {
    const el = document.createElement('div');
    el.className = 'side-session' + (it.id === S.sessionId ? ' sel' : '');
    const t = new Date(it.ts || 0).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    el.innerHTML = `<div class="ss-title">${esc(it.title || '新对话')}</div>
      <div class="ss-meta"><span>${it.count || 0} 条 · ${t}</span><button class="ss-del" title="删除">删</button></div>`;
    el.addEventListener('click', e => {
      if (e.target.classList.contains('ss-del')) return;
      switchView('chat');
      loadSession(it.id);
    });
    el.querySelector('.ss-del').addEventListener('click', async e => {
      e.stopPropagation();
      if (!(await confirmBox('删除「' + (it.title || '新对话') + '」？会先放进回收站，可恢复。'))) return;
      await api.invoke('sessions:delete', it.id);
      if (S.sessionId === it.id) { S.sessionId = ''; clearChat(); renderWelcome(); $('#chatTitle').textContent = '新对话'; }
      await refreshSessionSidebar();
    });
    box.appendChild(el);
  }
}

async function showTrash() {
  const files = await api.invoke('sessions:trash');
  const list = $('#trashList');
  list.innerHTML = '';
  if (!files.length) { list.innerHTML = '<div class="muted" style="padding:12px">回收站是空的</div>'; return; }
  for (const it of files) {
    const f = typeof it === 'string' ? it : it.file;
    const title = typeof it === 'string' ? it.replace(/-[0-9]+\.json$/, '') : (it.title || f.replace(/-[0-9]+\.json$/, ''));
    const meta = typeof it === 'string' ? f : `${it.count || 0} 条 · ${new Date(it.ts || 0).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}`;
    const el = document.createElement('div');
    el.className = 'history-item';
    el.innerHTML = `<div class="h-title">${esc(title)}</div><div class="h-meta">${esc(meta)}</div><button class="h-act" data-t="restore" title="恢复">恢复</button><button class="h-del" data-t="purge" title="彻底删除">彻底删除</button>`;
    el.querySelector('[data-t="restore"]').addEventListener('click', async () => {
      const r = await api.invoke('sessions:restore', f);
      if (!r || !r.id) { toast((r && r.error) || '恢复失败', true); return; }
      toast('已恢复');
      await refreshHistory();
      await loadSession(r.id);
      closeModal('historyModal');
    });
    el.querySelector('[data-t="purge"]').addEventListener('click', async () => {
      if (!(await confirmBox('彻底删除「' + f + '」？\n\n此操作不可恢复。'))) return;
      const r = await api.invoke('sessions:purge', f);
      if (!r || !r.ok) { toast((r && r.error) || '删除失败', true); return; }
      toast('已彻底删除');
      await showTrash();
    });
    list.appendChild(el);
  }
}

async function send() {
  if (S.streaming) return;
  const input = $('#input');
  const text = input.value.trim();
  if (!text && S.attachments.length === 0) return;
  if (!S.settings || !S.settings.chatModel) {
    toast('还没有选择模型，去「设置 → 模型」选一个 GGUF 文件', true);
    switchView('settings');
    return;
  }
  if (!$('#modelDot').classList.contains('ready')) {
    toast('正在加载本地模型，首次会慢一点…');
    const lr = await api.invoke('models:start');
    if (!lr || !lr.ok) {
      toast((lr && lr.error) || '模型加载失败，请到设置检查模型路径', true);
      switchView('settings');
      return;
    }
    $('#modelPillText').textContent = '模型已加载';
    $('#statusModel').textContent = '模型已加载';
    $('#modelDot').className = 'dot ready';
    $('#statusDot').className = 'dot ready';
    $('#statusPort').textContent = '端口 ' + lr.port;
    $('#statusCtx').textContent = 'ctx ' + (lr.nCtx || 0);
  }
  const history = S.messages.filter(m => m.role !== 'system').map(m => ({ role: m.role, text: m.text }));
  const attachments = S.attachments.slice();
  input.value = '';
  autoGrow();
  S.attachments = [];
  renderAttachments();
  if ($('#welcome')) $('#welcome').remove();
  runReset();
  runState('思考中', 'running');

  addMessage('user', text || '[附件]', { sources: [] });
  if ($('#chatTitle').textContent === '新对话' && text) $('#chatTitle').textContent = text.slice(0, 48);
  const id = 'r' + Date.now();
  S.streamId = id;
  S.streaming = true;
  $('#btnSend').classList.add('hidden');
  $('#btnStop').classList.remove('hidden');
  $('#input').disabled = false;

  const assistant = addMessage('assistant', '', { sources: [], noStore: true });
  assistant.body.innerHTML = '<p><span class="cursor"></span></p>';
  followStreamOn();
  const assistantMsg = { role: 'assistant', text: '', sources: [], tools: [] };
  S.messages.push(assistantMsg);
  const aid = id;
  S.assistants.set(aid, { el: assistant, msg: assistantMsg, content: '', best: '', thinking: '', streamingDone: false, renderRaf: 0 });

  const useResearch = $('#chipResearch').classList.contains('on');
  const useKb = $('#chipKb').classList.contains('on');
  const agentMode = $('#chipAgent').classList.contains('on');
  try {
    const r = await api.invoke('chat:send', {
      id, sessionId: S.sessionId, history, text,
      useResearch, useKb, agentMode,
      attachments,
    });
    const a = S.assistants.get(aid);
    if (a) {
      if (r && r.error && !a.content) {
        a.el.body.innerHTML = '<span style="color:#ff9b9b">' + esc(r.error) + '</span>';
        assistantMsg.text = r.error;
      }
      S.assistants.delete(aid);
    }
  } catch (e) {
    const a = S.assistants.get(aid);
    if (a) a.el.body.innerHTML = '<span style="color:#ff9b9b">' + esc(e.message) + '</span>';
    S.lastRunError = true;
    runState('失败', '');
    toast(e.message, true);
  } finally {
    S.streaming = false;
    $('#btnSend').classList.remove('hidden');
    $('#btnStop').classList.add('hidden');
    runState(S.lastRunError ? '失败' : '完成', S.lastRunError ? '' : 'ok');
    S.lastRunError = false;
    if (S.followStream || nearBottom()) scrollBottom();
    if (S.sessionId) {
      await api.invoke('sessions:save', { id: S.sessionId, messages: S.messages.filter(m => m.role !== 'system'), title: S.messages.find(m => m.role === 'user') ? S.messages.find(m => m.role === 'user').text.slice(0, 20) : '新对话' });
      refreshSessionSidebar();
    }
  }
}

function runState(text, kind) {
  const st = $('#runStatus');
  if (st) { st.textContent = text; st.className = kind || ''; }
  const list = $('#runList');
  const empty = list && list.querySelector('.run-empty');
  if (empty && text) empty.textContent = text === '思考中' ? '模型正在思考…' : text === '生成中' ? '正在输出正文…' : text === '执行工具' ? '正在执行工具…' : text;
}
function runReset() {
  const list = $('#runList');
  if (!list) return;
  list.innerHTML = '<div class="run-empty">正在准备任务…</div>';
  runState('准备', 'running');
}
function runAdd(name, ok, meta, runId) {
  const list = $('#runList');
  if (!list) return;
  const empty = list.querySelector('.run-empty');
  if (empty) empty.remove();
  if (runId) {
    const same = Array.from(list.querySelectorAll('.run-step')).find(x => x.dataset.runId === String(runId));
    if (same) {
      same.className = 'run-step ' + (ok === false ? 'fail' : ok === true ? 'ok' : 'running');
      same.querySelector('.rs-meta').textContent = ok === false ? '失败' : ok === true ? '完成' : '执行中';
      if (meta) same.querySelector('.rs-meta').title = meta;
      return;
    }
  }
  if (ok !== null && ok !== undefined) {
    const running = Array.from(list.querySelectorAll('.run-step.running')).reverse().find(x => x.dataset.name === name);
    if (running) {
      running.className = 'run-step ' + (ok === false ? 'fail' : 'ok');
      running.querySelector('.rs-meta').textContent = ok === false ? '失败' : '完成';
      if (meta) running.querySelector('.rs-meta').title = meta;
      return;
    }
  }
  const row = document.createElement('div');
  row.className = 'run-step ' + (ok === false ? 'fail' : ok === true ? 'ok' : 'running');
  row.dataset.name = name || '';
  if (runId) row.dataset.runId = String(runId);
  row.innerHTML = `<div class="rs-line"><span class="rs-name">${esc(name || '工具')}</span><span class="rs-meta">${esc(ok === false ? '失败' : ok === true ? '完成' : '执行中')}</span></div>${meta ? `<div class="rs-meta">${esc(meta)}</div>` : ''}`;
  list.appendChild(row);
  list.scrollTop = list.scrollHeight;
}

function retryMessage(wrap) {
  const msgEls = $$('.msg');
  let idx = msgEls.indexOf(wrap);
  // 找到这条回答之前的用户消息
  for (let i = idx - 1; i >= 0; i--) {
    if (msgEls[i].dataset.role === 'user') {
      const text = msgEls[i].querySelector('.text').innerText;
      $('#input').value = text;
      autoGrow();
      return;
    }
  }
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
  const t = document.getElementById(b.dataset.target);
  if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
}));
const settingsScroller = document.querySelector('.settings-main');
if (settingsScroller) {
  let navTick = 0;
  settingsScroller.addEventListener('scroll', () => {
    if (navTick) return;
    navTick = requestAnimationFrame(() => {
      navTick = 0;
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

function isProcessPlaceholder(text) {
  const s = String(text || '').trim();
  return /(已读取|已抓取|已搜索|命中页正文|命中页面|正在读取|正在抓取)/.test(s) && s.length <= 120;
}

api.on('chat:event', ev => {
  const a = S.assistants.get(ev.id);
  if (!a) return;
  if (ev.type === 'delta') {
    runState('生成中', 'running');
    a.content = cleanForDisplay(ev.text || '');
    if (a.content.trim() && !isProcessPlaceholder(a.content) && a.content.length > (a.best || '').length) a.best = a.content;
    scheduleStreamRender(a);
  } else if (ev.type === 'thinking') {
    a.thinking = ev.text || '';
    if (S.settings && S.settings.showThinking === false) return;
    let th = a.el.bub.querySelector('.thinking-box');
    if (!th) {
      th = document.createElement('details');
      th.className = 'thinking-box';
      th.open = true;
      th.innerHTML = '<summary>思考过程</summary><pre></pre>';
      a.el.bub.insertBefore(th, a.el.body);
    }
    th.querySelector('pre').textContent = a.thinking.slice(-2500);
  } else if (ev.type === 'tool') {
    const ok = ev.tool && ev.tool.result ? !!ev.tool.result.ok : null;
    const callId = String((ev.tool && ev.tool.id) || '');
    runAdd(ev.tool && ev.tool.name ? ev.tool.name : '工具', ok, ok === false ? (ev.tool.result.error || '') : '', callId);
    if (ok === null) runState('执行工具', 'running');
    else runState(ok ? '完成' : '失败', ok ? 'ok' : 'fail');
    const chip = document.createElement('div');
    chip.className = 'tool-chip' + (ok === false ? ' fail' : !ev.tool.result ? ' pending' : '');
    chip.dataset.tool = (ev.tool && ev.tool.name) || '工具';
    if (callId) chip.dataset.call = callId;
    const prev = Array.from(a.el.bub.querySelectorAll('.tool-chip')).reverse()
      .find(x => callId ? x.dataset.call === callId : (x.dataset.tool === chip.dataset.tool && x.classList.contains('pending')));
    chip.textContent = '🔧 ' + chip.dataset.tool + (ev.tool && ev.tool.result ? (ev.tool.result.ok ? ' · 完成' : ' · 失败') : ' · 执行中');
    attachToolDetail(chip, ev.tool);
    if (prev) {
      prev.className = chip.className;
      prev.textContent = chip.textContent;
      prev._tool = ev.tool;
    }
    else a.el.bub.insertBefore(chip, a.el.body);
    const prevTool = callId ? a.msg.tools.find(t => t && t.id === callId) : null;
    if (prevTool) Object.assign(prevTool, ev.tool);
    else a.msg.tools.push(ev.tool);
    const files = ev.tool && ev.tool.result && ev.tool.result.ok ? ev.tool.result.files : null;
    if (Array.isArray(files) && files.length) renderToolMedia(a.el.bub, files, ev.tool.name);
  } else if (ev.type === 'research') {
    S.currentSources = ev.items || [];
    const src = document.createElement('div');
    src.className = 'sources';
    src.innerHTML = (ev.items || []).map((s, i) => `<div class="src"><b>[${i + 1}]</b> <a href="${esc(s.url)}" target="_blank">${esc(s.title)}</a></div>`).join('');
    a.el.bub.appendChild(src);
    a.msg.sources = ev.items || [];
  } else if (ev.type === 'done') {
    if (a.renderRaf) { cancelAnimationFrame(a.renderRaf); a.renderRaf = 0; }
    a.streamingDone = true;
    const finalText = String(ev.text || '').trim();
    // 有些模型在工具轮结束时只回一句“已读取命中页正文”之类的过程占位。
    // 这时保留屏幕上已经流式显示的真实正文，避免回答突然被一行占位替换。
    const metaOnly = isProcessPlaceholder(finalText);
    a.content = metaOnly ? (a.best || a.content) : (finalText || a.content);
    // 若最后一帧已经是同一份正文，只移除光标，避免结束时整块 innerHTML 重排造成一次视觉跳动。
    if (a.lastRendered === a.content) {
      const cursor = a.el.body.querySelector('.cursor');
      if (cursor) cursor.remove();
    } else {
      a.el.body.innerHTML = md(a.content);
    }
    a.lastRendered = a.content;
    a.msg.text = a.content;
    a.msg.sources = ev.sources || a.msg.sources;
    a.msg.tools = Array.isArray(ev.tools) ? ev.tools : a.msg.tools;
    if (Array.isArray(ev.tools)) ev.tools.forEach(t => ensureToolChip(a, t));
    if (!a.content && Array.isArray(ev.tools) && ev.tools.length) {
      const last = ev.tools[ev.tools.length - 1];
      if (last && last.result && last.result.ok) a.content = '工具 `' + (last.name || '工具') + '` 已执行完成。\n\n' + String(last.result.output || '');
      a.msg.text = a.content;
      a.el.body.innerHTML = md(a.content);
    }
    a.msg.kb = ev.kb || a.msg.kb || [];
    if (ev.kb && ev.kb.length && !a.el.bub.querySelector('.kb-sources')) renderKbSources(ev.kb, a.el.bub);
    if (ev.sources && ev.sources.length && !a.el.bub.querySelector('.sources')) {
      const src = document.createElement('div');
      src.className = 'sources';
      src.innerHTML = ev.sources.map((s, i) => `<div class="src"><b>[${i + 1}]</b> <a href="${esc(s.url)}" target="_blank">${esc(s.title)}</a> <span>${esc(s.url)}</span></div>`).join('');
      a.el.bub.appendChild(src);
    }
    if (ev.validation && ev.sources && ev.sources.length) {
      const v = ev.validation;
      const cls = v.ok ? (v.issues && v.issues.length ? 'warn' : '') : 'bad';
      const chip = document.createElement('div');
      chip.className = 'validation ' + cls;
      chip.textContent = (v.ok ? '✓ 引用已核验' : '⚠ 引用需复核') + (v.issues && v.issues.length ? '：' + v.issues.slice(0, 3).join('；') : '');
      a.el.bub.appendChild(chip);
    }
    if (ev.memory && ev.memory.compacted > 0 && !a.el.bub.querySelector('.memory-chip')) {
      const mc = document.createElement('div');
      mc.className = 'tool-chip memory-chip';
      mc.textContent = '🧠 已压缩 ' + ev.memory.compacted + ' 条早期对话，保留目标、文件和未完成项';
      a.el.bub.appendChild(mc);
    }
    if (ev.usage && ev.usage.total_tokens) {
      const u = document.createElement('div');
      u.className = 'usage-line';
      u.textContent = `tokens ${ev.usage.prompt_tokens || 0} + ${ev.usage.completion_tokens || 0} = ${ev.usage.total_tokens} · ${ev.usage.predicted_per_second ? Number(ev.usage.predicted_per_second).toFixed(1) + ' tok/s' : ''}`;
      a.el.bub.appendChild(u);
    }
    S.assistants.delete(ev.id);
    S.streaming = false;
    runState('完成', 'ok');
    $('#btnSend').classList.remove('hidden');
    $('#btnStop').classList.add('hidden');
    // 长回答/研究轨迹完成后，若仍停在底部，用户只能看到末尾的工具记录，看不到结论。
    // 直接在正文块上加锚点：研究轨迹和来源都在正文前后，滚正文开头才能看到结论；
    // 用户主动用滚轮/触摸翻过页时不打断阅读。
    const msgs = $('#messages');
    if (a.el.body && a.el.body.scrollHeight > msgs.clientHeight * 0.5) {
      if (!S.userScrolled) a.el.body.scrollIntoView({ block: 'start' });
      else scrollBottom();
    } else {
      scrollBottom();
    }
    // 深研的最终结论由后端落盘，SSE 的 done.text 偶尔为空/只有过程占位，屏幕会停在轨迹。
    // 以已保存的会话正文为准回填一次，保证“完成”后正文和结论真实可见，而不是只看到来源列表。
    setTimeout(async () => {
      try {
        const rows = await api.invoke('sessions:get', S.sessionId);
        const stored = (Array.isArray(rows) ? rows : []).slice().reverse().find(m => m && m.role === 'assistant');
        const text = String((stored && stored.text) || '');
        if (text.length > 200 && a.el.body && !a.el.body.textContent.includes(text.slice(0, 40))) {
          a.content = text;
          a.msg.text = text;
          a.el.body.innerHTML = md(text);
          a.lastRendered = text;
        }
        if (!S.userScrolled && a.el.body && a.el.body.scrollHeight > msgs.clientHeight * 0.5) {
          a.el.body.scrollIntoView({ block: 'start' });
        }
      } catch (_) {}
    }, 600);
  } else if (ev.type === 'error') {
    a.el.body.innerHTML = '<span style="color:#ff9b9b">' + esc(ev.error || '出错了') + '</span>';
    a.msg.text = ev.error || '出错了';
    S.assistants.delete(ev.id);
    S.streaming = false;
    runState('失败', '');
    $('#btnSend').classList.remove('hidden');
    $('#btnStop').classList.add('hidden');
  }
});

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

$('#btnAttach').addEventListener('click', async () => {
  const p = await api.invoke('dialog:file', { filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }] });
  if (!p) return;
  const r = await api.invoke('file:readData', p);
  if (r && r.ok) {
    S.attachments.push({ type: 'image', name: p.split(/[\\/]/).pop(), data: r.data, mime: r.mime, path: p });
    renderAttachments();
  } else toast((r && r.error) || '读取图片失败', true);
});
let mediaBusy = false;
['dragover', 'drop'].forEach(ev => document.addEventListener(ev, e => e.preventDefault()));
document.addEventListener('drop', e => {
  const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
  if (!files.length) return;
  const imgs = files.filter(f => /^image\//.test(f.type));
  if (!imgs.length) { toast('这里只接收图片；音频/视频请用「音视频」按钮', true); return; }
  for (const f of imgs.slice(0, 8)) {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      S.attachments.push({ type: 'image', name: f.name, data: dataUrl.slice(comma + 1), mime: f.type, path: f.path || '' });
      renderAttachments();
    };
    reader.readAsDataURL(f);
  }
});
$('#btnMedia').addEventListener('click', async () => {
  if (mediaBusy) { toast('正在转写，请稍等…'); return; }
  const p = await api.invoke('dialog:media');
  if (!p) return;
  mediaBusy = true;
  const btn = $('#btnMedia');
  btn.disabled = true;
  const hintEl = $('#composerHint');
  const oldHint = hintEl.textContent;
  hintEl.textContent = '正在准备解码…';
  const off = api.on('media:progress', d => { hintEl.textContent = d.text || '正在处理…'; });
  try {
    const r = await api.invoke('media:transcribe', p);
    if (!r || !r.ok) { toast((r && r.error) || '转写失败', true); return; }
    if (!r.text) { toast('没有识别到语音内容', true); return; }
    const input = $('#input');
    const tag = r.kind === 'video' ? '视频' : '音频';
    const head = `【${tag}转写：${r.file} · ${Math.round(r.duration)}s】`;
    const ask = `\n\n请先通读上面的${tag}转写，给出：\n1. 一句话结论\n2. 关键要点（带时间点）\n3. 需要跟进的事项`;
    input.value = head + '\n' + r.text + ask;
    autoGrow(); input.focus();
    toast(`转写完成：${Math.round(r.duration)} 秒，${r.engine}`);
  } catch (e) {
    toast('转写失败：' + e.message, true);
  } finally {
    off();
    mediaBusy = false;
    btn.disabled = false;
    hintEl.textContent = oldHint;
  }
});
let genBusy = false;
const baseName = p => String(p || '').split(/[\\/]/).pop();

$('#btnGen').addEventListener('click', async () => {
  if (genBusy) { toast('正在处理上一个音视频任务…'); return; }
  const act = await api.invoke('dialog:mediaAction');
  if (act === 5 || act === undefined || act === null || act < 0) return;
  const input = $('#input');
  const text = input.value.trim();
  const hintEl = $('#composerHint');
  const oldHint = hintEl.textContent;
  const off = api.on('media:progress', d => { hintEl.textContent = d.text || '正在处理…'; });
  genBusy = true;
  try {
    if (act === 0) {
      if (!text) { toast('先在输入框写要朗读的文字，再点「成 → 文字转语音」', true); return; }
      const out = await api.invoke('dialog:save', {
        title: '保存生成的语音', defaultPath: '语音-' + new Date().toISOString().slice(0, 10) + '.mp3',
        filters: [{ name: 'MP3', extensions: ['mp3'] }, { name: 'WAV', extensions: ['wav'] }]
      });
      if (!out) return;
      hintEl.textContent = '本地语音合成中…';
      const r = await api.invoke('media:tts', text, out, { rate: 0 });
      if (!r || !r.ok) { toast((r && r.error) || '语音合成失败', true); return; }
      toast(`已生成 ${baseName(r.file)}（${Math.round(r.bytes / 1024)} KB）`);
      if (await confirmBox('语音已生成，打开所在文件夹？')) api.invoke('app:reveal', r.file);
      return;
    }
    if (act === 1) {
      if (!text) { toast('先在输入框写旁白文字，再选一张图片生成视频', true); return; }
      const img = await api.invoke('dialog:file', {
        title: '选一张图片作为画面', properties: ['openFile'],
        filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }]
      });
      if (!img) return;
      const out = await api.invoke('dialog:save', {
        title: '保存生成的视频', defaultPath: '旁白视频-' + new Date().toISOString().slice(0, 10) + '.mp4',
        filters: [{ name: 'MP4 视频', extensions: ['mp4'] }]
      });
      if (!out) return;
      hintEl.textContent = '先本地合成旁白，再和图片合成视频…';
      const r = await api.invoke('media:narrationVideo', text, img, out, { width: 1280, height: 720 });
      if (!r || !r.ok) { toast((r && r.error) || '生成视频失败', true); return; }
      toast(`已生成 ${baseName(r.file)}（${(r.bytes / 1024 / 1024).toFixed(1)} MB）`);
      if (await confirmBox('视频已生成，打开所在文件夹？')) api.invoke('app:reveal', r.file);
      return;
    }
    if (act === 4) {
      if (!text) { toast('先在输入框写视频主题，再点「AI 分镜视频」', true); return; }
      const out = await api.invoke('dialog:save', {
        title: '保存 AI 分镜视频', defaultPath: 'AI分镜视频-' + new Date().toISOString().slice(0, 10) + '.mp4',
        filters: [{ name: 'MP4 视频', extensions: ['mp4'] }]
      });
      if (!out) return;
      hintEl.textContent = '生成画面、旁白并合成视频，免费图像通道可能要等一会儿…';
      const r = await api.invoke('media:aiVideo', {
        prompt: text, out, count: 1, duration: 6, width: 1280, height: 720,
        narration: true, narration_text: text,
      });
      if (!r || !r.ok) { toast((r && r.error) || 'AI 分镜视频生成失败', true); return; }
      toast(`已生成 ${baseName(r.file)}（${(r.bytes / 1024 / 1024).toFixed(1)} MB）`);
      if (await confirmBox('视频已生成，打开所在文件夹？')) api.invoke('app:reveal', r.file);
      return;
    }
    if (act === 2) {
      const p = await api.invoke('dialog:media');
      if (!p) return;
      const dir = await api.invoke('dialog:folder');
      if (!dir) return;
      const sec = Math.max(1, Math.min(60, parseInt(window.prompt('每隔几秒抽一帧？（1-60，默认 5）', '5') || '5', 10)));
      hintEl.textContent = '正在抽帧…';
      const r = await api.invoke('media:frames', p, dir, { interval: sec, max: 40 });
      if (!r || !r.ok) { toast((r && r.error) || '抽帧失败', true); return; }
      toast(`已抽出 ${r.count} 帧到 ${baseName(dir)}`);
      if (await confirmBox(`已抽出 ${r.count} 帧，打开文件夹查看？`)) api.invoke('app:reveal', dir);
      return;
    }
    if (act === 3) {
      const p = await api.invoke('dialog:media');
      if (!p) return;
      hintEl.textContent = '正在读取媒体信息…';
      const r = await api.invoke('media:probe', p);
      if (!r || !r.ok) { toast((r && r.error) || '读取失败', true); return; }
      input.value = `【媒体信息：${r.file}】\n类型：${r.kind}\n时长：${r.duration.toFixed(2)} 秒\n`
        + (r.hasVideo ? `画面：${r.width}x${r.height} · ${r.videoCodec}\n` : '')
        + (r.hasAudio ? `音轨：${r.audioCodec}\n` : '音轨：无\n')
        + `\n原始信息：\n${r.raw}`;
      autoGrow(); input.focus();
      toast(`读取完成：${r.kind} · ${r.duration.toFixed(1)} 秒`);
      return;
    }
  } catch (e) {
    toast('处理失败：' + e.message, true);
  } finally {
    off();
    genBusy = false;
    hintEl.textContent = oldHint;
  }
});
$('#btnMic').addEventListener('click', async () => {  if (S.recorder && S.recorder.state === 'recording') {
    S.recorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream, { mimeType: 'audio/webm' });
    const chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      S.recorder = null;
      const blob = new Blob(chunks, { type: 'audio/webm' });
      toast('正在转写…');
      try {
        const wav = await blobToWav(blob);
        const r = await api.invoke('voice:transcribe', { data: wav, mime: 'audio/wav' });
        if (r && r.ok && r.text) {
          const input = $('#input');
          input.value = (input.value ? input.value + ' ' : '') + r.text;
          autoGrow(); input.focus();
          toast('已转写：' + r.engine);
        } else {
          const buf = await blob.arrayBuffer();
          S.attachments.push({ type: 'audio', name: '录音.webm', data: b64Bytes(new Uint8Array(buf)), mime: 'audio/webm' });
          renderAttachments();
          toast((r && r.error) || '转写失败，已作为音频附件添加', true);
        }
      } catch (e) { toast('转写失败：' + e.message, true); }
    };
    rec.start();
    S.recorder = rec;
    toast('录音中…再点麦克风停止');
  } catch (e) { toast('无法录音：' + e.message, true); }
});

function b64Bytes(u8) {
  let s = '';
  const step = 0x8000;
  for (let i = 0; i < u8.length; i += step) s += String.fromCharCode.apply(null, u8.subarray(i, i + step));
  return btoa(s);
}

async function blobToWav(blob) {
  const ab = await blob.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const audio = await ctx.decodeAudioData(ab.slice(0));
  const ch = audio.getChannelData(0);
  const rate = audio.sampleRate;
  const buf = new ArrayBuffer(44 + ch.length * 2);
  const dv = new DataView(buf);
  const w = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + ch.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  w(36, 'data'); dv.setUint32(40, ch.length * 2, true);
  let off = 44;
  for (let i = 0; i < ch.length; i++) {
    const s = Math.max(-1, Math.min(1, ch[i]));
    dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true); off += 2;
  }
  await ctx.close();
  return 'data:audio/wav;base64,' + b64Bytes(new Uint8Array(buf));
}

function renderAttachments() {
  const row = $('#attachRow');
  row.innerHTML = '';
  S.attachments.forEach((a, i) => {
    const el = document.createElement('div');
    el.className = 'attach';
    el.innerHTML = a.type === 'image' ? `<img src="${a.data}">` : `<div style="display:grid;place-items:center;height:100%;font-size:20px">🎵</div>`;
    const x = document.createElement('button');
    x.className = 'x'; x.textContent = '✕';
    x.addEventListener('click', () => { S.attachments.splice(i, 1); renderAttachments(); });
    el.appendChild(x);
    row.appendChild(el);
  });
}

// ---------------------------------------------------------------- 设置

function fillSettings() {
  const s = S.settings;
  if (!s) return;
  $('#setCtx').value = s.ctx;
  $('#setGpu').value = s.gpuLayers;
  $('#setThreads').value = s.threads;
  $('#setBatch').value = s.batch;
  $('#setTemp').value = s.temperature;
  $('#setTopP').value = s.topP;
  $('#setTopK').value = s.topK;
  $('#setRepeat').value = s.repeatPenalty;
  $('#setMaxTokens').value = s.maxTokens;
  $('#setReasoningBudget').value = s.reasoningBudget == null ? -1 : s.reasoningBudget;
  $('#setMinAnswerTokens').value = s.minAnswerTokens == null ? 768 : s.minAnswerTokens;
  $('#setPort').value = s.port || 18080;
  $('#setAuxPort').value = s.auxPort || 18081;
  $('#setAuxCtx').value = s.auxCtx == null ? 8192 : s.auxCtx;
  $('#setAuxLoadTimeout').value = s.auxLoadTimeoutSec == null ? 300 : s.auxLoadTimeoutSec;
  $('#setAuxTimeout').value = s.auxTimeoutSec == null ? 180 : s.auxTimeoutSec;
  $('#setMediaEngine').value = s.mediaEngine || 'auto';
  $('#setSearchPort').value = s.searchPort || 18082;
  $('#setSearchCtx').value = s.searchCtx == null ? 8192 : s.searchCtx;
  $('#setSearchLoadTimeout').value = s.searchLoadTimeoutSec == null ? 300 : s.searchLoadTimeoutSec;
  $('#setSearchTimeout').value = s.searchTimeoutSec == null ? 180 : s.searchTimeoutSec;
  $('#setSearchPlanner').value = s.searchPlanner || 'auto';
  $('#setVisionEngine').value = s.visionEngine || 'auto';
  $('#setVisionCtx').value = s.visionCtx == null ? 0 : s.visionCtx;
  $('#setVisionPort').value = s.visionPort || 18083;
  $('#setVisionLoadTimeout').value = s.visionLoadTimeoutSec == null ? 300 : s.visionLoadTimeoutSec;
  $('#setVisionTimeout').value = s.visionTimeoutSec == null ? 600 : s.visionTimeoutSec;
  $('#setVisionMaxTokens').value = s.visionMaxTokens == null ? 0 : s.visionMaxTokens;
  $('#setAsrEngine').value = s.asrEngine || 'auto';
  $('#setAsrCtx').value = s.asrCtx == null ? 0 : s.asrCtx;
  $('#setAsrPort').value = s.asrPort || 18084;
  $('#setAsrLoadTimeout').value = s.asrLoadTimeoutSec == null ? 300 : s.asrLoadTimeoutSec;
  $('#setAsrTimeout').value = s.asrTimeoutSec == null ? 600 : s.asrTimeoutSec;
  $('#setAsrMaxTokens').value = s.asrMaxTokens == null ? 0 : s.asrMaxTokens;
  $('#setTranslateEngine').value = s.translateEngine || 'auto';
  $('#setTranslateCtx').value = s.translateCtx == null ? 0 : s.translateCtx;
  $('#setTranslatePort').value = s.translatePort || 18085;
  $('#setTranslateLoadTimeout').value = s.translateLoadTimeoutSec == null ? 300 : s.translateLoadTimeoutSec;
  $('#setTranslateTimeout').value = s.translateTimeoutSec == null ? 300 : s.translateTimeoutSec;
  $('#setTranslateMaxTokens').value = s.translateMaxTokens == null ? 0 : s.translateMaxTokens;
  $('#setMusicEngine').value = s.musicEngine || 'auto';
  $('#setMusicCtx').value = s.musicCtx == null ? 0 : s.musicCtx;
  $('#setMusicPort').value = s.musicPort || 18086;
  $('#setMusicLoadTimeout').value = s.musicLoadTimeoutSec == null ? 300 : s.musicLoadTimeoutSec;
  $('#setMusicTimeout').value = s.musicTimeoutSec == null ? 600 : s.musicTimeoutSec;
  $('#setMusicMaxTokens').value = s.musicMaxTokens == null ? 0 : s.musicMaxTokens;
  $('#setMusicGenUrl').value = s.musicGenUrl || '';
  $('#setMusicGenKey').value = s.musicGenKey || '';
  $('#setMusicGenModel').value = s.musicGenModel || '';
  $('#setMusicGenFormat').value = s.musicGenFormat || 'mp3';
  $('#setMusicGenTimeout').value = s.musicGenTimeoutSec == null ? 180 : s.musicGenTimeoutSec;
  $('#setTtsEngine').value = s.ttsEngine || 'auto';
  $('#setTtsApiUrl').value = s.ttsApiUrl || '';
  $('#setTtsApiKey').value = s.ttsApiKey || '';
  $('#setTtsApiModel').value = s.ttsApiModel || '';
  $('#setTtsVoice').value = s.ttsVoice || '';
  $('#setTtsFormat').value = s.ttsFormat || 'mp3';
  $('#setTtsApiTimeout').value = s.ttsApiTimeoutSec == null ? 180 : s.ttsApiTimeoutSec;
  $('#setImageEngine').value = s.imageEngine || 'auto';
  $('#setRerankCtx').value = s.rerankCtx == null ? 0 : s.rerankCtx;
  $('#setRerankPort').value = s.rerankPort || 18090;
  $('#setRerankLoadTimeout').value = s.rerankLoadTimeoutSec == null ? 300 : s.rerankLoadTimeoutSec;
  $('#setRerankTimeout').value = s.rerankTimeoutSec == null ? 20 : s.rerankTimeoutSec;
  $('#setRerankAutoStart').checked = s.rerankAutoStart !== false;
  $('#setRerankUrl').value = s.rerankUrl || '';
  $('#setEmbedCtx').value = s.embedCtx == null ? 1024 : s.embedCtx;
  $('#setEmbedBatch').value = s.embedBatch == null ? 512 : s.embedBatch;
  $('#setProvider').value = s.provider === 'remote' ? 'remote' : 'local';
  $('#setRemoteBase').value = s.remoteBase || '';
  $('#setRemoteKey').value = s.remoteKey || '';
  $('#setRemoteModel').value = s.remoteModel || '';
  $('#setContextFill').value = s.contextFill == null ? 0.9 : s.contextFill;
  $('#setPromptReserve').value = s.promptReserve == null ? 1800 : s.promptReserve;
  $('#setSingleRatio').value = s.singleMessageRatio == null ? 0.45 : s.singleMessageRatio;
  $('#setMemorySummary').checked = s.memorySummaryEnabled !== false;
  $('#setMemorySummaryRatio').value = s.memorySummaryRatio == null ? 0.2 : s.memorySummaryRatio;
  $('#setMemoryCompactAfter').value = s.memoryCompactAfter == null ? 40 : s.memoryCompactAfter;
  $('#setToolFailLimit').value = s.toolFailLimit == null ? 2 : s.toolFailLimit;
  $('#setCodeMaxFiles').value = s.codeMaxFiles == null ? 500 : s.codeMaxFiles;
  $('#setRepoMapBudget').value = s.repoMapBudget == null ? 0 : s.repoMapBudget;
  $('#setMultiEditMaxOps').value = s.multiEditMaxOps == null ? 400 : s.multiEditMaxOps;
  $('#setResearchPreset').value = s.researchPreset || 'auto';
  $('#setResearchDepth').value = s.deepResearchDepth == null ? 0 : s.deepResearchDepth;
  $('#setResearchSources').value = s.deepResearchSources == null ? 0 : s.deepResearchSources;
  $('#setResearchConcurrency').value = s.deepResearchConcurrency == null ? 0 : s.deepResearchConcurrency;
  $('#setResearchGapRounds').value = s.deepResearchGapRounds == null ? -1 : s.deepResearchGapRounds;
  $('#setResearchGapQueries').value = s.deepResearchGapQueries == null ? 0 : s.deepResearchGapQueries;
  $('#setResearchBudget').value = s.deepResearchBudget == null ? 0 : s.deepResearchBudget;
  $('#setResearchCitationRepair').value = s.researchCitationRepairAttempts == null ? 1 : s.researchCitationRepairAttempts;
  $('#setResearchCriticRounds').value = s.researchCriticRounds == null ? 1 : s.researchCriticRounds;
  $('#setResearchKbResults').value = s.researchKbResults == null ? 0 : s.researchKbResults;
  $('#setResearchKbToRemote').checked = !!s.researchKbToRemote;
  $('#setImageMaxSide').value = s.imageMaxSide == null ? 2048 : s.imageMaxSide;
  $('#setImageMaxCount').value = s.imageMaxCount == null ? 4 : s.imageMaxCount;
  $('#setImageInfoChartLocal').checked = s.imageInfoChartLocal !== false;
  $('#setImageMaxSteps').value = s.imageMaxSteps == null ? 150 : s.imageMaxSteps;
  $('#setVideoMaxW').value = s.videoMaxWidth == null ? 3840 : s.videoMaxWidth;
  $('#setVideoMaxH').value = s.videoMaxHeight == null ? 2160 : s.videoMaxHeight;
  $('#setVideoMaxFps').value = s.videoMaxFps == null ? 60 : s.videoMaxFps;
  $('#setVideoMaxDuration').value = s.videoMaxDuration == null ? 60 : s.videoMaxDuration;
  $('#setVideoMaxScenes').value = s.videoMaxScenes == null ? 6 : s.videoMaxScenes;
  $('#setToolPackUrl').value = s.toolPackUrl || '';
  $('#setToolPackMaxFiles').value = s.toolPackMaxFiles == null ? 30 : s.toolPackMaxFiles;
  $('#setToolPackMaxMb').value = s.toolPackMaxMb == null ? 2 : s.toolPackMaxMb;
  $('#setToolSchemaLimit').value = s.toolSchemaLimit == null ? 6 : s.toolSchemaLimit;
  $('#setToolPromptChars').value = s.toolPromptChars == null ? 120 : s.toolPromptChars;
  $('#setScanDepth').value = s.modelScanDepth || 12;
  $('#setModelProfile').value = s.modelProfile || 'auto';
  $('#setScanLimit').value = s.modelScanLimit || 2000;
  $('#setModelLoadTimeout').value = s.modelLoadTimeoutSec == null ? 600 : s.modelLoadTimeoutSec;
  $('#setModelStopTimeout').value = s.modelStopTimeoutSec == null ? 5 : s.modelStopTimeoutSec;
  $('#setToolOutCap').value = s.toolOutputCap == null ? 24000 : s.toolOutputCap;
  $('#setToolFallbackChars').value = s.toolFallbackChars == null ? 4000 : s.toolFallbackChars;
  $('#setToolPackTimeout').value = s.toolPackTimeoutSec == null ? 30 : s.toolPackTimeoutSec;
  $('#setMcpServers').value = s.mcpServers || '';
  $('#setMcpTimeout').value = s.mcpTimeoutSec == null ? 300 : s.mcpTimeoutSec;
  $('#setDownloadCap').value = s.downloadCapMb || 0;
  $('#setDownloadTimeout').value = s.downloadTimeoutSec || 0;
  $('#setDownloadReserve').value = s.downloadReserveMb == null ? 512 : s.downloadReserveMb;
  $('#setModelDownloadIdle').value = s.modelDownloadIdleSec == null ? 60 : s.modelDownloadIdleSec;
  $('#setResearchPageChars').value = s.researchPageChars == null ? 5000 : s.researchPageChars;
  $('#setResearchFetchChars').value = s.researchFetchChars == null ? 18000 : s.researchFetchChars;
  $('#setResearchSnippetChars').value = s.researchSnippetChars == null ? 1200 : s.researchSnippetChars;
  $('#setTaskLedgerEnabled').checked = s.taskLedgerEnabled !== false;
  $('#setTaskLedgerInjectChars').value = s.taskLedgerInjectChars == null ? 6000 : s.taskLedgerInjectChars;
  $('#setTaskLedgerDir').value = s.taskLedgerDir || '';
  $('#setTtsMaxChars').value = s.ttsMaxChars || 0;
  $('#setTtsTimeout').value = s.ttsTimeoutSec == null ? 600 : s.ttsTimeoutSec;
  $('#setWriteCap').value = s.writeCapMb || 2;
  $('#setListCap').value = s.listCap == null ? 300 : s.listCap;
  $('#setAllowCodeExec').checked = !!s.allowCodeExec;
  $('#setSandboxIsolateEnv').checked = s.sandboxIsolateEnv !== false;
  $('#setSandboxTrackChanges').checked = s.sandboxTrackChanges !== false;
  $('#setSandboxBlockNetwork').checked = s.sandboxBlockNetwork !== false;
  $('#setSandboxScrubSecrets').checked = s.sandboxScrubSecrets !== false;
  $('#setSandboxTrackLimit').value = s.sandboxTrackLimit == null ? 20000 : s.sandboxTrackLimit;
  $('#setSandboxCommandMaxChars').value = s.sandboxCommandMaxChars == null ? 6000 : s.sandboxCommandMaxChars;
  $('#setSandboxMaxCodeKb').value = s.sandboxMaxCodeKb == null ? 1024 : s.sandboxMaxCodeKb;
  $('#setSandboxMaxArgs').value = s.sandboxMaxArgs == null ? 50 : s.sandboxMaxArgs;
  $('#setCodeTimeout').value = s.codeTimeoutSec || 120;
  $('#setTestTimeout').value = s.testTimeoutSec || 900;
  $('#setCodeTaskRepairAttempts').value = s.codeTaskRepairAttempts == null ? 2 : s.codeTaskRepairAttempts;
  $('#setApkDir').value = s.apkProjectDir || '';
  $('#setApkTask').value = s.apkTask || 'assembleDebug';
  $('#setApkTimeout').value = s.apkBuildTimeoutSec || 1800;
  $('#setJdkHome').value = s.jdkHome || '';
  $('#setAndroidSdk').value = s.androidSdkDir || '';
  $('#setGradleHome').value = s.gradleUserHome || '';
  $('#setRuntimeDir').value = s.runtimeDir || '';
  $('#setImageApiUrl').value = s.imageApiUrl || '';
  $('#setImageApiKey').value = s.imageApiKey || '';
  $('#setImageFallback').checked = s.imageFallback !== false;
  $('#setImageFallbackModel').value = s.imageFallbackModel || 'flux';
  $('#setImageFallbackKey').value = s.imageFallbackKey || '';
  $('#setImageTimeout').value = s.imageTimeoutSec || 90;
  $('#setImageModel').value = s.imageApiModel || '';
  $('#setImageSampler').value = s.imageSampler || 'Euler a';
  $('#setAgentSteps').value = s.agentSteps == null ? 8 : s.agentSteps;
  const legacyThinking = s.deepThinking === true ? 'on' : s.deepThinking === false ? 'off' : 'auto';
  $('#setThinkingMode').value = ['auto', 'on', 'off'].includes(s.thinkingMode) ? s.thinkingMode : legacyThinking;
  $('#setThinkingBudgetPreset').value = ['auto','off','minimal','low','medium','high','xhigh','max','custom'].includes(s.thinkingBudgetPreset) ? s.thinkingBudgetPreset : 'auto';
  $('#setReasoningBudget').value = s.reasoningBudget == null ? -1 : s.reasoningBudget;
  $('#setReasoningEffort').value = s.reasoningEffort || 'default';
  $('#setReasoningPreserve').checked = s.reasoningPreserve !== false;
  updateThinkingControls();
  $('#setShowThinking').checked = s.showThinking !== false;
  $('#setSystem').value = s.systemPrompt || '';
  $('#setEngine').value = ['bing', 'so', 'ddg'].includes(s.searchEngine) ? s.searchEngine : 'bing';
  $('#setProxy').value = s.proxy || '';
  $('#setSearchPages').value = s.searchPages || 2;
  $('#setSearchMaxPages').value = s.searchMaxPages || 5;
  $('#setGithubToken').value = s.githubToken || '';
  $('#setSemanticKey').value = s.semanticScholarApiKey || '';
  $('#setSearchRss').checked = s.searchRss !== false;
  $('#setBlacklist').value = (s.siteBlacklist || []).join('\n');
  const sources = s.searchSources || ['bing', 'so', 'ddg', 'hn', 'stackoverflow', 'github', 'arxiv', 'openalex', 'pubmed'];
  $('#srcBing').checked = sources.includes('bing');
  $('#srcSo').checked = sources.includes('so');
  $('#srcDdg').checked = sources.includes('ddg');
  $('#srcHn').checked = sources.includes('hn');
  $('#srcStack').checked = sources.includes('stackoverflow');
  $('#srcGithub').checked = sources.includes('github');
  $('#srcArxiv').checked = sources.includes('arxiv');
  $('#srcSemantic').checked = sources.includes('semantic');
  $('#srcOpenalex').checked = sources.includes('openalex');
  $('#srcPubmed').checked = sources.includes('pubmed');
  $('#srcSearxng').checked = sources.includes('searxng');
  $('#setSearxngUrl').value = s.searxngUrl || '';
  $('#setRerankUrl').value = s.rerankUrl || '';
  $('#setAdblock').checked = !!s.adblock;
  $('#setUseKb').checked = !!s.useKb;
  $('#setTts').checked = !!s.tts;
  $('#setLocalApi').checked = !!s.localApi;
  $('#setApiPort').value = s.apiPort || 11434;
  $('#setApiToken').value = s.apiToken || '';
  $('#setApiHost').value = s.apiHost || '0.0.0.0';
  $('#setReadCap').value = s.readCapMb == null ? 32 : s.readCapMb;
  $('#setReadPageChars').value = s.readPageChars == null ? 12000 : s.readPageChars;
  $('#setBackupCap').value = s.backupWorkspaceCapMb == null ? 0 : s.backupWorkspaceCapMb;
  $('#setAutoStart').checked = !!s.autoStart;
  $('#setBackupWorkspace').checked = !!s.backupWorkspace;
  $('#apiHint').textContent = s.localApi ? '已开启 · 0.0.0.0:' + (s.apiPort || 11434) : '';
  const wi = S.info && S.info.workspaceInfo;
  $('#setWorkspace').textContent = (wi && wi.effective) || s.workspace || (S.info && S.info.workspace) || '';
  $('#setWorkspaceHint').textContent = wi
    ? (wi.fallbackUsed ? '设置路径不可用，已动态回退到「' + wi.source + '」：' + wi.effective : '当前来源：' + wi.source)
    : '';
  $('#aboutVer').textContent = 'v' + (S.info ? S.info.version : '0.1.0');
  const fv = $('#footVer'); if (fv) fv.textContent = 'v' + (S.info ? S.info.version : '0.1.0');
  if (S.info && S.info.hardware) {
    $('#aboutHw').textContent = S.info.hardware.cores + ' 核 · ' + S.info.hardware.memGB + 'G 内存 · ' + S.info.hardware.arch;
  }
  renderModelDirs();
  refreshKb();
  refreshTools();
}

async function refreshTools() {
  const r = await api.invoke('tools:list');
  const list = Array.isArray(r) ? r : [];
  const box = $('#toolList');
  if (box) box.textContent = list.map(t => '• ' + t.name + ' — ' + (t.description || '').slice(0, 64)).join('\n') || '没有加载到扩展工具';
  const hint = $('#toolListHint');
  if (hint) hint.textContent = list.length ? '已加载 ' + list.length + ' 个可调用工具' : '';
}

async function refreshModelLibrary() {
  const lib = $('#modelLibrary');
  if (!lib) return;
  const r = await api.invoke('models:catalog');
  if (!r || !r.ok) {
    lib.innerHTML = '<div class="run-empty">模型库读取失败：' + esc((r && r.error) || '未知错误') + '</div>';
    return;
  }
  S.catalog = r.packs || [];
  const dir = $('#modelLibDir');
  if (dir) dir.textContent = r.dir || '未设置模型目录';
  lib.innerHTML = '';
  for (const p of S.catalog) {
    const files = p.files || [];
    const have = files.filter(f => f.installed).length;
    const allHave = files.length > 0 && have === files.length;
    const prog = S.downloads[p.id];
    const near = p.nearby || [];
    const card = document.createElement('div');
    card.className = 'model-card';
    const roleNames = { main: '主模型', embed: '嵌入', rerank: '重排', asr: '语音', vision: '视觉', code: '代码', image: '图片', video: '视频' };
    const bytesOf = x => Math.round((x && (x.sizeGB || x.totalGB) || 0) * 1024 * 1024 * 1024);
    card.innerHTML = `<div class="mc-head"><div><div class="mc-title">${esc(p.title || p.id)}</div><div class="mc-meta">${esc(roleNames[p.role] || p.role)} · ${esc(p.tier || '')} · ${sizeText(bytesOf(p))}</div></div><span class="mc-badge ${allHave ? 'on' : ''}">${allHave ? '已安装' : have ? have + '/' + files.length + ' 个文件' : near.length ? '本机有同族' : '未安装'}</span></div>
      <div class="mc-files">${files.map(f => `<div class="mc-file ${f.installed ? 'on' : ''}"><span>${esc(f.name)}</span><span>${sizeText(bytesOf(f))}${f.installed ? ' · 已就位' : ''}</span></div>`).join('')}</div>
      ${near.length ? `<div class="mc-file on"><span>本机同族：${esc(near[0].name)}</span><span>${near[0].sizeGB}GB</span></div>` : ''}
      ${p.why ? `<div class="mc-why">${esc(p.why)}</div>` : ''}
      <div class="model-progress ${prog ? '' : 'hidden'}"><div class="mp-bar"><div class="mp-fill" style="width:${prog ? Math.max(1, Math.round(prog.percent || 0)) : 0}%"></div></div><div class="mp-text">${prog ? esc(prog.file || '准备中') + ' · ' + Math.round(prog.percent || 0) + '% · ' + sizeText(prog.bytes || 0) + ' / ' + sizeText(prog.total || 0) : ''}</div></div>
      <div class="mc-foot">
        ${allHave ? '<button class="small-btn" data-use="' + esc(p.id) + '">填入设置</button>' : '<button class="small-btn" data-download="' + esc(p.id) + '" ' + (prog || !files.length ? 'disabled' : '') + '>下载</button>'}
        ${!allHave && near.length ? '<button class="small-btn" data-use-nearby="' + esc(p.id) + '">用本机同族</button>' : ''}
        ${files[0] && files[0].url ? '<a class="mc-src" href="' + esc(files[0].url) + '" target="_blank" rel="noreferrer">源文件</a>' : ''}
        ${prog ? '<button class="small-btn" data-cancel="' + esc(p.id) + '">取消</button>' : ''}
        ${prog && prog.error ? '<span class="mc-error">' + esc(prog.error) + '</span>' : ''}
      </div>`;
    lib.appendChild(card);
  }
}

async function downloadPack(id) {
  if (S.downloads[id]) return;
  S.downloads[id] = { percent: 0, file: '', bytes: 0, total: 0 };
  await refreshModelLibrary();
  const r = await api.invoke('models:download', { id });
  delete S.downloads[id];
  await refreshModelLibrary();
  if (r && r.ok) {
    S.settings = await api.invoke('settings:get');
    toast('模型下载完成，已刷新可选列表');
    refreshModels();
  } else {
    toast((r && r.error) || '下载失败', true);
  }
}

function bindModelLibrary() {
  const lib = $('#modelLibrary');
  if (!lib) return;
  lib.addEventListener('click', async e => {
    const use = e.target.closest('[data-use]');
    if (use) {
      const pack = (S.catalog || []).find(p => p.id === use.dataset.use);
      if (!pack) return;
      const files = (pack.files || []).filter(f => f.installed);
      if (!files.length) return;
      const main = files.find(f => !f.mmproj);
      const mm = files.find(f => f.mmproj);
      if (pack.role === 'main') {
        if (main) S.settings.chatModel = main.path;
        if (mm) S.settings.mmproj = mm.path;
      } else if (pack.role === 'vision') {
        if (main) S.settings.visionModel = main.path;
        if (mm) S.settings.visionMmproj = mm.path;
      } else if (pack.role === 'asr') {
        if (main) S.settings.asrModel = main.path;
        if (mm) S.settings.asrMmproj = mm.path;
      } else if (pack.role === 'rerank') {
        S.settings.rerankModel = files[0].path;
      } else if (pack.role === 'embed') {
        S.settings.embeddingModel = files[0].path;
      } else {
        toast('该模型属于「' + (pack.role || '其他') + '」角色，当前没有对应设置槽位', true);
        return;
      }
      S.settings = await api.invoke('settings:save', S.settings);
      fillSettings();
      refreshModels();
      toast('已填入对应角色设置，可在「专用模型」里核对');
      return;
    }
    const dl = e.target.closest('[data-download]');
    if (dl) { downloadPack(dl.dataset.download); return; }
    const nb = e.target.closest('[data-use-nearby]');
    if (nb) {
      const pack = (S.catalog || []).find(p => p.id === nb.dataset.useNearby);
      if (!pack || !pack.nearby || !pack.nearby.length) return;
      const near = pack.nearby[0];
      const isMm = !!near.mmproj;
      if (pack.role === 'main') {
        if (isMm) S.settings.mmproj = near.path; else S.settings.chatModel = near.path;
      } else if (pack.role === 'vision') {
        if (isMm) S.settings.visionMmproj = near.path; else S.settings.visionModel = near.path;
      } else if (pack.role === 'asr') {
        if (isMm) S.settings.asrMmproj = near.path; else S.settings.asrModel = near.path;
      } else if (pack.role === 'rerank') {
        S.settings.rerankModel = near.path;
      } else if (pack.role === 'embed') {
        S.settings.embeddingModel = near.path;
      } else {
        toast('同族文件属于代码/其他角色，暂不填入设置', true);
        return;
      }
      S.settings = await api.invoke('settings:save', S.settings);
      fillSettings();
      refreshModels();
      toast('已填入本机同族模型：' + near.name);
      return;
    }
    const cancel = e.target.closest('[data-cancel]');
    if (cancel) {
      await api.invoke('models:downloadCancel', cancel.dataset.cancel);
      toast('已请求取消下载');
    }
  });
  api.on('models:download', d => {
    S.downloads[d.id] = { percent: d.status === 'done' ? 100 : (d.percent || 0), file: d.file || '', bytes: d.received || 0, total: d.total || 0, error: d.error || '' };
    const card = lib.querySelector('[data-download="' + d.id + '"], [data-cancel="' + d.id + '"]');
    const holder = card ? card.closest('.model-card') : null;
    if (holder) {
      const box = holder.querySelector('.model-progress');
      if (box) box.classList.remove('hidden');
      const fill = holder.querySelector('.mp-fill');
      if (fill) fill.style.width = Math.max(1, Math.round(S.downloads[d.id].percent)) + '%';
      const text = holder.querySelector('.mp-text');
      if (text) text.textContent = (d.file || '准备中') + ' · ' + Math.round(S.downloads[d.id].percent) + '% · ' + sizeText(d.received || 0) + ' / ' + sizeText(d.total || 0);
      if (d.status === 'done' || d.status === 'error') refreshModelLibrary();
    } else {
      refreshModelLibrary();
    }
  });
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
  const music = $('#setMusicModel'), musicMm = $('#setMusicMmproj');
  const rerank = $('#setRerankModel');
  const textSelects = [aux, search, vision, asr, translate, music, rerank];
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
  if (S.settings.musicModel) selectPath(music, S.settings.musicModel);
  if (S.settings.musicMmproj) selectPath(musicMm, S.settings.musicMmproj);
  if (S.settings.rerankModel) selectPath(rerank, S.settings.rerankModel);
  if (S.settings.embeddingModel) selectPath(em, S.settings.embeddingModel);
  if (chat.value) refreshModelProfile();
  refreshAdvice();
  refreshModelLibrary();
}

function renderModelPlan(r) {
  const box = $('#modelPlan');
  if (!box) return;
  const state = { installed: ['已安装', 'on'], missing: ['推荐·待下载', 'miss'], nearby: ['同族可用', 'miss'], reuse: ['复用主模型', ''], external: ['外部/需 GPU', 'ext'] };
  box.innerHTML = '';
  for (const x of r.roles || []) {
    const [label, cls] = state[x.status] || ['—', ''];
    const card = document.createElement('div');
    card.className = 'plan-card';
    card.innerHTML = `<div class="pc-head"><span class="pc-role">${esc(x.title)}</span><span class="pc-state ${cls}">${label}</span></div>
      <div class="pc-model">${esc(x.label)}</div>
      ${x.status === 'nearby' && x.found ? `<div class="pc-near">本机同族：${esc(x.found.name)}</div>` : ''}
      ${x.cloud ? `<div class="pc-cloud">全网备选：${esc(x.cloud)}</div>` : ''}
      ${x.alt ? `<div class="pc-alt">次级：${esc(x.alt)}</div>` : ''}
      ${x.why ? `<div class="pc-why">${esc(x.why)}</div>` : ''}
      ${x.downloadUrl ? `<a class="pc-link" href="${esc(x.downloadUrl)}" target="_blank" rel="noreferrer">下载 / 查看源文件</a>` : ''}`;
    box.appendChild(card);
  }
  renderSpecialPlan(r.special);
}

function specialActual(title) {
  const s = S.settings || {};
  if (title === '检索重排') {
    const model = String(s.rerankModel || '').trim();
    if (!model) return null;
    return { role: 'rerank', model: model.split(/[\\/]/).pop(), mmproj: '' };
  }
  const map = {
    '视觉读取': ['visionEngine', 'visionModel', 'visionMmproj', 'vision'],
    '语音转写': ['asrEngine', 'asrModel', 'asrMmproj', 'asr'],
    '翻译': ['translateEngine', 'translateModel', 'translateMmproj', 'translate'],
    '音乐理解': ['musicEngine', 'musicModel', 'musicMmproj', 'music'],
  };
  const keys = map[title];
  if (!keys) return null;
  const [engineKey, modelKey, mmprojKey, role] = keys;
  const model = String(s[modelKey] || '').trim();
  if (!model) return null;
  const engine = String(s[engineKey] || 'auto');
  // auto 时只要有专用模型就走专用槽位；显式 main/aux 则不算已配置。
  if (engine !== 'auto' && engine !== role) return null;
  return { role, model: model.split(/[\\/]/).pop(), mmproj: s[mmprojKey] ? String(s[mmprojKey]).split(/[\\/]/).pop() : '' };
}

function renderSpecialPlan(list) {
  const box = $('#specialPlan');
  if (!box) return;
  box.innerHTML = '';
  const state = { installed: ['已安装/可用', 'on'], missing: ['待配置', 'miss'], reuse: ['复用', ''], external: ['外部服务', 'ext'], builtin: ['系统内置', 'on'] };
  const engineText = { auto: '自动', main: '主模型', aux: '辅助多模态', vision: '专用视觉', asr: '专用语音', translate: '专用翻译', music: '专用音乐', api: '外部 API', sapi: '系统语音', rerank: '本地重排', rules: '规则打分' };
  for (const x of list || []) {
    const act = specialActual(x.title);
    const [label, cls] = act ? ['已配置/可用', 'on'] : (state[x.status] || ['—', '']);
    const route = act
      ? `已配置：${engineText[act.role] || '专用模型'} · ${act.model}`
      : `建议：${engineText[x.engine] || x.engine || '自动'}${x.model ? ' · ' + x.model : ''}`;
    const near = act ? act.mmproj : x.mmproj;
    const card = document.createElement('div');
    card.className = 'plan-card';
    card.innerHTML = `<div class="pc-head"><span class="pc-role">${esc(x.title)}</span><span class="pc-state ${cls}">${label}</span></div>
      <div class="pc-model">${esc(route)}</div>
      ${near ? `<div class="pc-near">投影：${esc(near)}</div>` : ''}
      <div class="pc-why">${esc(act ? '当前设置会真实启动这个独立槽位；改路由/模型后按新设置生效。' : (x.reason || ''))}</div>
      ${x.downloadUrl ? `<a class="pc-link" href="${esc(x.downloadUrl)}" target="_blank" rel="noreferrer">查看模型</a>` : ''}`;
    box.appendChild(card);
  }
}

async function refreshAdvice() {
  const out = $('#advisorOut');
  const plan = $('#modelPlan');
  if (!out && !plan) return;
  if (out) out.textContent = '正在按硬件评估推荐组合…';
  if (plan) plan.innerHTML = '<div class="run-empty">正在评估项目功能与模型…</div>';
  const profile = $('#setModelProfile').value || (S.settings && S.settings.modelProfile) || 'auto';
  const r = await api.invoke('models:advice', { profile });
  if (!r || !r.ok) {
    if (out) out.textContent = (r && r.error) || '评估失败';
    if (plan) plan.innerHTML = '<div class="run-empty">评估失败：' + esc((r && r.error) || '未知错误') + '</div>';
    return;
  }
  S.advice = r;
  renderModelPlan(r);
  const hw = r.hardware || {};
  const gpu = r.gpu ? `${r.gpu.name} · ${r.gpu.vramGB}GB 显存` : '未检测到 NVIDIA 显存（按 CPU 档）';
  const mark = { installed: '● 已安装', missing: '○ 未安装', nearby: '◐ 同族可用', reuse: '↺ 复用主模型', external: '↗ 外部/需 GPU' };
  const lines = [];
  lines.push(`硬件：${hw.cpu || '未知'} · ${hw.memGB || '?'}GB 内存 · ${gpu}`);
  const backend = hw.gpu && hw.gpu.available ? 'GPU 后端可用' : '运行时无 GPU 后端（CPU 模式）';
  lines.push(`推理后端：${backend}${hw.gpu && hw.gpu.devices && hw.gpu.devices.length ? ' · ' + hw.gpu.devices.join(', ') : ''}`);
  lines.push(`档位：${r.profileLabel} — ${r.summary}`);
  if (r.note) lines.push(`口径：${r.note}`);
  for (const x of r.roles || []) {
    lines.push(`${mark[x.status] || '·'} ${x.title}：${x.label}${x.status === 'installed' ? '（本机：' + x.shown + '）' : ''}`);
    if (x.status === 'missing' && x.download) lines.push(`    下载：${x.download}`);
    if (x.downloadUrl) lines.push(`    源文件：${x.downloadUrl}`);
    if (x.alt) lines.push(`    本地备选：${x.alt}`);
    if (x.cloud) lines.push(`    全网备选：${x.cloud}`);
    if (x.why) lines.push(`    理由：${x.why}`);
  }
  if (r.warnings && r.warnings.length) lines.push('注意：' + r.warnings.join('；'));
  const patchKeys = Object.keys(r.patch || {});
  const patchLabel = { chatModel: '主模型', mmproj: '视觉投影', auxModel: '辅助多模态模型', auxMmproj: '辅助视觉投影', searchModel: '联网研究模型', searchMmproj: '搜索模型投影', embeddingModel: '嵌入模型', rerankModel: '本地重排模型' };
  lines.push(patchKeys.length
    ? '可选：把本机已存在的同名推荐文件填入设置（' + patchKeys.map(k => patchLabel[k] || k).join(' / ') + '），不改变上面的推荐组合。'
    : '上面的推荐文件本机还没有；先按“下载”项获取，再扫描模型。');
  if (out) out.textContent = lines.join('\n');
}

async function applyAdvice() {
  const a = S.advice;
  if (!a || !a.ok) { toast('先点「重新评估」'); return; }
  const patch = Object.assign(collectSettings(), a.patch || {});
  if (!patch.chatModel) { toast('没有可填入的主模型，先下载/扫描模型'); return; }
  S.settings = await api.invoke('settings:save', patch);
  fillSettings();
  await refreshModels();
  toast('已填入本机同名的推荐文件；推荐组合本身不变');
}

function applySpecialAdvice() {
  const a = S.advice;
  if (!a || !a.ok || !a.special) { toast('先点「重新评估」'); return; }
  const map = {
    vision: ['#setVisionEngine', 'visionEngine'],
    asr: ['#setAsrEngine', 'asrEngine'],
    translate: ['#setTranslateEngine', 'translateEngine'],
    music: ['#setMusicEngine', 'musicEngine'],
    musicgen: ['#setMusicGenModel', null],
    tts: ['#setTtsEngine', 'ttsEngine'],
    imagegen: ['#setImageEngine', 'imageEngine'],
  };
  for (const x of a.special) {
    const m = map[x.key];
    if (x.key === 'rerank') {
      const el = $('#setRerankModel');
      if (el && x.found && x.found.path && Array.from(el.options).some(o => o.value === x.found.path)) el.value = x.found.path;
      continue;
    }
    if (!m) continue;
    if (x.key === 'musicgen') {
      if (!$('#setMusicGenModel').value && x.model && !/服务/.test(x.model)) $('#setMusicGenModel').value = x.model;
      continue;
    }
    const el = $(m[0]);
    if (el && x.engine && x.engine !== 'unset' && Array.from(el.options).some(o => o.value === x.engine)) el.value = x.engine;
  }
  toast('已填入推荐路由；专用模型留空即自动复用，保存后生效');
}
function sizeText(n) {
  if (!n) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n > 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

const THINKING_EFFORT_LABELS = { default: '模型默认', minimal: '极简', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最大' };

function updateThinkingControls(profile, rec) {
  const preset = ($('#setThinkingBudgetPreset') && $('#setThinkingBudgetPreset').value) || 'auto';
  const custom = $('#reasoningBudgetCustomRow');
  if (custom) custom.style.display = preset === 'custom' ? '' : 'none';
  const hint = $('#thinkingBudgetHint');
  if (hint) {
    const labels = { off: '0（关闭）', minimal: '256', low: '1024', medium: '2048', high: '4096', xhigh: '8192', max: '-1（不限）', custom: '使用右侧数值' };
    hint.textContent = preset === 'auto'
      ? (rec && Number(rec.budget) >= 0 ? '自动推荐 ' + rec.budget + ' tokens；简单问答自动 0' : '选择主模型后显示推荐值')
      : (labels[preset] || preset);
  }
  const effort = $('#setReasoningEffort');
  const effortHint = $('#thinkingEffortHint');
  if (effort) {
    const levels = profile && profile.supportsEffort ? (profile.effortLevels || ['default']) : ['default'];
    const cur = effort.value || 'default';
    effort.innerHTML = '';
    for (const l of levels) {
      const o = document.createElement('option');
      o.value = l; o.textContent = THINKING_EFFORT_LABELS[l] || l;
      effort.appendChild(o);
    }
    effort.value = levels.includes(cur) ? cur : (levels[0] || 'default');
    effort.disabled = !(profile && profile.supportsEffort);
    if (effortHint) effortHint.textContent = profile && profile.supportsEffort ? '模板支持 reasoning_effort' : '该模型模板没有推理强度参数';
  }
  const out = $('#thinkingProfileOut');
  if (out && profile) {
    const kind = profile.kind === 'none' ? '不支持思考' : profile.kind === 'always' ? '始终思考，不能关闭' : '混合思考，可开关';
    out.textContent = '思考能力：' + (profile.family || '未知模型') + ' · ' + kind
      + (profile.supportsEnableThinking ? ' · 支持 enable_thinking' : '')
      + (profile.supportsSoftSwitch ? ' · 支持 /think' : '')
      + (rec && rec.budget ? ' · 自动推荐 ' + rec.budget + ' tokens' : '')
      + (profile.note ? '。' + profile.note : '');
  } else if (out) {
    out.textContent = '思考能力：选择主模型后自动识别。';
  }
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

function collectSettings() {
  return {
    chatModel: $('#setChatModel').value || S.settings.chatModel,
    mmproj: $('#setMmproj').value,
    auxModel: $('#setAuxModel').value,
    auxMmproj: $('#setAuxMmproj').value,
    auxCtx: Number($('#setAuxCtx').value) || 0,
    auxPort: Number($('#setAuxPort').value) || 18081,
    auxLoadTimeoutSec: Number($('#setAuxLoadTimeout').value) || 300,
    auxTimeoutSec: Number($('#setAuxTimeout').value) || 180,
    mediaEngine: $('#setMediaEngine').value || 'auto',
    searchModel: $('#setSearchModel').value,
    searchMmproj: $('#setSearchMmproj').value,
    searchCtx: Number($('#setSearchCtx').value) || 0,
    searchPort: Number($('#setSearchPort').value) || 18082,
    searchLoadTimeoutSec: Number($('#setSearchLoadTimeout').value) || 300,
    searchTimeoutSec: Number($('#setSearchTimeout').value) || 180,
    visionEngine: $('#setVisionEngine').value || 'auto',
    visionModel: $('#setVisionModel').value,
    visionMmproj: $('#setVisionMmproj').value,
    visionCtx: Number($('#setVisionCtx').value) || 0,
    visionPort: Number($('#setVisionPort').value) || 18083,
    visionLoadTimeoutSec: Number($('#setVisionLoadTimeout').value) || 300,
    visionTimeoutSec: Number($('#setVisionTimeout').value) || 600,
    visionMaxTokens: Number($('#setVisionMaxTokens').value) || 0,
    asrEngine: $('#setAsrEngine').value || 'auto',
    asrModel: $('#setAsrModel').value,
    asrMmproj: $('#setAsrMmproj').value,
    asrCtx: Number($('#setAsrCtx').value) || 0,
    asrPort: Number($('#setAsrPort').value) || 18084,
    asrLoadTimeoutSec: Number($('#setAsrLoadTimeout').value) || 300,
    asrTimeoutSec: Number($('#setAsrTimeout').value) || 600,
    asrMaxTokens: Number($('#setAsrMaxTokens').value) || 0,
    translateEngine: $('#setTranslateEngine').value || 'auto',
    translateModel: $('#setTranslateModel').value,
    translateMmproj: $('#setTranslateMmproj').value,
    translateCtx: Number($('#setTranslateCtx').value) || 0,
    translatePort: Number($('#setTranslatePort').value) || 18085,
    translateLoadTimeoutSec: Number($('#setTranslateLoadTimeout').value) || 300,
    translateTimeoutSec: Number($('#setTranslateTimeout').value) || 300,
    translateMaxTokens: Number($('#setTranslateMaxTokens').value) || 0,
    musicEngine: $('#setMusicEngine').value || 'auto',
    musicModel: $('#setMusicModel').value,
    musicMmproj: $('#setMusicMmproj').value,
    musicCtx: Number($('#setMusicCtx').value) || 0,
    musicPort: Number($('#setMusicPort').value) || 18086,
    musicLoadTimeoutSec: Number($('#setMusicLoadTimeout').value) || 300,
    musicTimeoutSec: Number($('#setMusicTimeout').value) || 600,
    musicMaxTokens: Number($('#setMusicMaxTokens').value) || 0,
    musicGenUrl: $('#setMusicGenUrl').value.trim(),
    musicGenKey: $('#setMusicGenKey').value.trim(),
    musicGenModel: $('#setMusicGenModel').value.trim(),
    musicGenFormat: $('#setMusicGenFormat').value.trim() || 'mp3',
    musicGenTimeoutSec: Number($('#setMusicGenTimeout').value) || 180,
    ttsEngine: $('#setTtsEngine').value || 'auto',
    ttsApiUrl: $('#setTtsApiUrl').value.trim(),
    ttsApiKey: $('#setTtsApiKey').value.trim(),
    ttsApiModel: $('#setTtsApiModel').value.trim(),
    ttsVoice: $('#setTtsVoice').value.trim(),
    ttsFormat: $('#setTtsFormat').value.trim() || 'mp3',
    ttsApiTimeoutSec: Number($('#setTtsApiTimeout').value) || 180,
    imageEngine: $('#setImageEngine').value || 'auto',
    rerankModel: $('#setRerankModel').value,
    rerankCtx: Number($('#setRerankCtx').value) || 0,
    rerankPort: Number($('#setRerankPort').value) || 18090,
    rerankLoadTimeoutSec: Number($('#setRerankLoadTimeout').value) || 300,
    rerankTimeoutSec: Number($('#setRerankTimeout').value) || 20,
    rerankAutoStart: $('#setRerankAutoStart').checked,
    searchPlanner: $('#setSearchPlanner').value || 'auto',
    embeddingModel: $('#setEmbedModel').value,
    ctx: Number($('#setCtx').value) || 0,
    gpuLayers: Number($('#setGpu').value),
    threads: Number($('#setThreads').value) || 0,
    batch: Number($('#setBatch').value) || 0,
    port: Number($('#setPort').value) || 18080,
    embedCtx: Number($('#setEmbedCtx').value) || 0,
    embedBatch: Number($('#setEmbedBatch').value) || 0,
    provider: $('#setProvider').value,
    remoteBase: $('#setRemoteBase').value.trim(),
    remoteKey: $('#setRemoteKey').value.trim(),
    remoteModel: $('#setRemoteModel').value.trim(),
    contextFill: Number($('#setContextFill').value) || 0.9,
    promptReserve: Number($('#setPromptReserve').value) || 0,
    singleMessageRatio: Number($('#setSingleRatio').value) || 0.45,
    memorySummaryEnabled: $('#setMemorySummary').checked,
    memorySummaryRatio: Math.max(0.01, Math.min(0.5, Number($('#setMemorySummaryRatio').value) || 0.2)),
    memoryCompactAfter: Math.max(0, Number($('#setMemoryCompactAfter').value) || 0),
    temperature: Number($('#setTemp').value),
    topP: Number($('#setTopP').value),
    topK: Number($('#setTopK').value),
    repeatPenalty: Number($('#setRepeat').value),
    maxTokens: Number($('#setMaxTokens').value) || 0,
    reasoningBudget: Number($('#setReasoningBudget').value) >= -1 ? Number($('#setReasoningBudget').value) : -1,
    minAnswerTokens: Number($('#setMinAnswerTokens').value) || 0,
    toolPackUrl: $('#setToolPackUrl').value.trim(),
    toolPackMaxFiles: Number($('#setToolPackMaxFiles').value) || 30,
    toolPackMaxMb: Number($('#setToolPackMaxMb').value) || 2,
    toolSchemaLimit: Math.max(0, Number($('#setToolSchemaLimit').value) || 0),
    toolPromptChars: Math.max(0, Number($('#setToolPromptChars').value) || 0),
    modelScanDepth: Number($('#setScanDepth').value) || 12,
    modelScanLimit: Number($('#setScanLimit').value) || 2000,
    modelLoadTimeoutSec: Number($('#setModelLoadTimeout').value) || 600,
    modelStopTimeoutSec: Number($('#setModelStopTimeout').value) || 5,
    toolOutputCap: Number($('#setToolOutCap').value) || 0,
    toolFallbackChars: Math.max(0, Number($('#setToolFallbackChars').value) || 0),
    toolPackTimeoutSec: Math.max(1, Number($('#setToolPackTimeout').value) || 30),
    mcpServers: $('#setMcpServers').value.trim(),
    mcpTimeoutSec: Math.max(1, Number($('#setMcpTimeout').value) || 300),
    toolFailLimit: Number($('#setToolFailLimit').value),
    codeMaxFiles: Number($('#setCodeMaxFiles').value) || 0,
    repoMapBudget: Number($('#setRepoMapBudget').value) || 0,
    multiEditMaxOps: Number($('#setMultiEditMaxOps').value) || 0,
    researchPreset: $('#setResearchPreset').value || 'auto',
    deepResearchDepth: Math.max(0, Number($('#setResearchDepth').value) || 0),
    deepResearchSources: Math.max(0, Number($('#setResearchSources').value) || 0),
    deepResearchConcurrency: Math.max(0, Number($('#setResearchConcurrency').value) || 0),
    deepResearchGapRounds: Number($('#setResearchGapRounds').value) >= -1 ? Number($('#setResearchGapRounds').value) : -1,
    deepResearchGapQueries: Math.max(0, Number($('#setResearchGapQueries').value) || 0),
    deepResearchBudget: Math.max(0, Number($('#setResearchBudget').value) || 0),
    researchCitationRepairAttempts: Math.max(0, Number($('#setResearchCitationRepair').value) || 0),
    researchCriticRounds: Math.max(0, Number($('#setResearchCriticRounds').value) || 0),
    researchKbResults: Math.max(0, Number($('#setResearchKbResults').value) || 0),
    researchKbToRemote: $('#setResearchKbToRemote').checked,
    downloadCapMb: Number($('#setDownloadCap').value) || 0,
    downloadTimeoutSec: Math.max(0, Number($('#setDownloadTimeout').value) || 0),
    downloadReserveMb: Math.max(0, Number($('#setDownloadReserve').value) || 0),
    modelDownloadIdleSec: Math.max(0, Number($('#setModelDownloadIdle').value) || 0),
    researchPageChars: Math.max(1, Number($('#setResearchPageChars').value) || 5000),
    researchFetchChars: Math.max(1, Number($('#setResearchFetchChars').value) || 18000),
    researchSnippetChars: Math.max(1, Number($('#setResearchSnippetChars').value) || 1200),
    taskLedgerEnabled: $('#setTaskLedgerEnabled').checked,
    taskLedgerInjectChars: Math.max(500, Number($('#setTaskLedgerInjectChars').value) || 6000),
    taskLedgerDir: $('#setTaskLedgerDir').value.trim(),
    ttsMaxChars: Math.max(0, Number($('#setTtsMaxChars').value) || 0),
    ttsTimeoutSec: Math.max(10, Number($('#setTtsTimeout').value) || 600),
    writeCapMb: Number($('#setWriteCap').value) || 2,
    listCap: Number($('#setListCap').value) >= 0 ? Number($('#setListCap').value) : 300,
    allowCodeExec: $('#setAllowCodeExec').checked,
    sandboxIsolateEnv: $('#setSandboxIsolateEnv').checked,
    sandboxTrackChanges: $('#setSandboxTrackChanges').checked,
    sandboxBlockNetwork: $('#setSandboxBlockNetwork').checked,
    sandboxScrubSecrets: $('#setSandboxScrubSecrets').checked,
    sandboxTrackLimit: Math.max(0, Number($('#setSandboxTrackLimit').value) || 0),
    sandboxCommandMaxChars: Math.max(0, Number($('#setSandboxCommandMaxChars').value) || 0),
    sandboxMaxCodeKb: Math.max(0, Number($('#setSandboxMaxCodeKb').value) || 0),
    sandboxMaxArgs: Math.max(0, Number($('#setSandboxMaxArgs').value) || 0),
    codeTimeoutSec: Number($('#setCodeTimeout').value) || 120,
    testTimeoutSec: Number($('#setTestTimeout').value) || 900,
    codeTaskRepairAttempts: Math.max(0, Number($('#setCodeTaskRepairAttempts').value) || 0),
    apkProjectDir: $('#setApkDir').value.trim(),
    apkTask: $('#setApkTask').value.trim() || 'assembleDebug',
    apkBuildTimeoutSec: Number($('#setApkTimeout').value) || 1800,
    jdkHome: $('#setJdkHome').value.trim(),
    androidSdkDir: $('#setAndroidSdk').value.trim(),
    gradleUserHome: $('#setGradleHome').value.trim(),
    runtimeDir: $('#setRuntimeDir').value.trim(),
    imageApiUrl: $('#setImageApiUrl').value.trim(),
    imageApiKey: $('#setImageApiKey').value.trim(),
    imageApiModel: $('#setImageModel').value.trim(),
    imageFallback: $('#setImageFallback').checked,
    imageFallbackModel: $('#setImageFallbackModel').value.trim() || 'flux',
    imageFallbackKey: $('#setImageFallbackKey').value.trim(),
    imageTimeoutSec: Number($('#setImageTimeout').value) || 90,
    imageInfoChartLocal: $('#setImageInfoChartLocal').checked,
    imageSampler: $('#setImageSampler').value.trim() || 'Euler a',
    imageMaxSide: Number($('#setImageMaxSide').value) || 0,
    imageMaxCount: Number($('#setImageMaxCount').value) || 1,
    imageMaxSteps: Number($('#setImageMaxSteps').value) || 1,
    videoMaxWidth: Number($('#setVideoMaxW').value) || 0,
    videoMaxHeight: Number($('#setVideoMaxH').value) || 0,
    videoMaxFps: Number($('#setVideoMaxFps').value) || 0,
    videoMaxDuration: Number($('#setVideoMaxDuration').value) || 0,
    videoMaxScenes: Number($('#setVideoMaxScenes').value) || 1,
    agentSteps: Number($('#setAgentSteps').value),
    thinkingMode: $('#setThinkingMode').value || 'auto',
    thinkingBudgetPreset: $('#setThinkingBudgetPreset').value || 'auto',
    reasoningBudget: Number($('#setReasoningBudget').value),
    reasoningEffort: $('#setReasoningEffort').value || 'default',
    reasoningFormat: S.settings.reasoningFormat || 'deepseek',
    reasoningPreserve: $('#setReasoningPreserve').checked,
    showThinking: $('#setShowThinking').checked,
    systemPrompt: $('#setSystem').value,
    searchEngine: $('#setEngine').value,
    searchSources: ['bing', 'so', 'ddg', 'hn', 'stackoverflow', 'github', 'arxiv', 'semantic', 'openalex', 'pubmed', 'searxng'].filter(k => $('#src' + ({ bing: 'Bing', so: 'So', ddg: 'Ddg', hn: 'Hn', stackoverflow: 'Stack', github: 'Github', arxiv: 'Arxiv', semantic: 'Semantic', openalex: 'Openalex', pubmed: 'Pubmed', searxng: 'Searxng' })[k]).checked),
    searchPages: Number($('#setSearchPages').value) || 2,
    searchMaxPages: Number($('#setSearchMaxPages').value) || 5,
    searchRss: $('#setSearchRss').checked,
    siteBlacklist: $('#setBlacklist').value.split(/[\n,，]+/).map(x => x.trim()).filter(Boolean),
    githubToken: $('#setGithubToken').value.trim(),
    searxngUrl: $('#setSearxngUrl').value.trim(),
    rerankUrl: $('#setRerankUrl').value.trim(),
    semanticScholarApiKey: $('#setSemanticKey').value.trim(),
    proxy: $('#setProxy').value.trim(),
    adblock: $('#setAdblock').checked,
    useKb: $('#setUseKb').checked,
    tts: $('#setTts').checked,
    localApi: $('#setLocalApi').checked,
    apiPort: Number($('#setApiPort').value) || 11434,
    apiToken: $('#setApiToken').value.trim(),
    apiHost: $('#setApiHost').value.trim() || '0.0.0.0',
    readCapMb: Number($('#setReadCap').value) || 0,
    readPageChars: Number($('#setReadPageChars').value),
    backupWorkspaceCapMb: Number($('#setBackupCap').value) || 0,
    autoStart: $('#setAutoStart').checked,
    backupWorkspace: $('#setBackupWorkspace').checked,
    modelProfile: $('#setModelProfile').value || 'auto',
  };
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
function markSettingsDirty() {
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
  refreshAdvice();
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
$('#btnModelEval').addEventListener('click', refreshModelProfile);
$('#btnModelAdvice').addEventListener('click', refreshAdvice);
$('#btnApplyAdvice').addEventListener('click', applyAdvice);
$('#btnSpecialAdvice').addEventListener('click', applySpecialAdvice);
$('#btnSpecialTest').addEventListener('click', async () => {
  const out = $('#specialTestOut');
  if (!out) return;
  out.classList.remove('hidden');
  out.textContent = '正在按已保存设置逐个加载并推理…（每个模型测完会自动卸载）';
  const btn = $('#btnSpecialTest');
  btn.disabled = true;
  try {
    S.settings = await api.invoke('settings:save', collectSettings());
    const r = await api.invoke('aux:test', ['vision', 'asr', 'translate', 'music']);
    const rows = (r && r.results) || [];
    out.textContent = rows.map(x => {
      if (x.skipped) return '○ ' + (x.label || x.role) + '：' + x.reason;
      if (x.ok) return '✓ ' + (x.label || x.role) + '：通过 · 端口 ' + x.port + ' · ' + x.ms + 'ms · ' + (x.reply || 'OK');
      return '✗ ' + (x.label || x.role) + '：' + (x.error || '失败');
    }).join('\n');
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
$('#setModelProfile').addEventListener('change', refreshAdvice);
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
  if (r && r.ok) { S.settings.workspace = r.root; $('#setWorkspace').textContent = r.root; $('#statusWs').textContent = '工作区 ' + r.root; loadTree(); toast('工作区已切换'); }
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
  else if (r && !r.canceled) toast((r && r.error) || '备份失败', true);
});
$('#btnRestore').addEventListener('click', async () => {
  if (!(await confirmBox('导入备份会覆盖当前设置、会话和知识库，模型路径会保留本机设置。继续？'))) return;
  const r = await api.invoke('backup:import');
  if (r && r.ok) { toast('备份已导入，正在刷新…'); setTimeout(() => location.reload(), 500); }
  else if (r && !r.canceled) toast((r && r.error) || '导入失败', true);
});
$('#setLocalApi').addEventListener('change', async e => {
  if (e.target.checked) { const r = await api.invoke('localapi:start'); $('#apiHint').textContent = r.ok ? '端口 ' + r.port : '启动失败'; }
  else { await api.invoke('localapi:stop'); $('#apiHint').textContent = ''; }
});

// 知识库
function kbSourceName(p) {
  return String(p || '').replace(/\\/g, '/').split('/').pop();
}
async function refreshKb() {
  const r = await api.invoke('kb:list');
  const docs = (r && r.docs) || [];
  $('#kbStats').textContent = docs.length + ' 份资料 · ' + ((r && r.stats && r.stats.chars) || 0) + ' 字';
  const list = $('#kbList');
  list.innerHTML = '';
  if (!docs.length) { list.innerHTML = '<div class="muted" style="padding:8px">知识库还是空的：可以多选本地文件，或粘贴一段文本。</div>'; return; }
  for (const d of docs) {
    const el = document.createElement('div');
    el.className = 'kb-item';
    const src = d.source ? `<span class="src" title="${esc(d.source)}">${esc(kbSourceName(d.source))}</span>` : '';
    el.innerHTML = `<span class="t" title="${esc(d.title)}">${esc(d.title)}</span>${src}<span class="m">${d.chunks || 0} 段 · ${d.chars || 0} 字</span><button class="h-view">查看</button><button class="h-del">删</button>`;
    el.querySelector('.h-view').addEventListener('click', async () => {
      const rd = await api.invoke('kb:read', d.id);
      $('#kbResult').textContent = rd && rd.text ? ('【' + d.title + '】\n\n' + rd.text.slice(0, 20000) + (rd.text.length > 20000 ? '\n\n…（仅预览前 20000 字）' : '')) : '读不到这份资料的原文（文件可能已被手动删除）。';
    });
    el.querySelector('.h-del').addEventListener('click', async () => {
      if (!(await confirmBox('从知识库删除「' + d.title + '」？原文件不会动。'))) return;
      await api.invoke('kb:remove', d.id); refreshKb(); toast('已从知识库移除');
    });
    list.appendChild(el);
  }
}
$('#btnAddKbFile').addEventListener('click', async () => {
  const r = await api.invoke('kb:addFile');
  if (r && r.ok) {
    const failed = (r.failed || []).length ? '，失败 ' + r.failed.length + ' 个' : '';
    refreshKb(); toast('已加入 ' + r.added + ' 份资料' + failed);
  } else if (r && r.error) toast(r.error, true);
});
$('#btnOpenKbDir').addEventListener('click', async () => {
  const r = await api.invoke('kb:openDir');
  if (r && r.ok) toast('已打开资料目录');
  else toast((r && r.error) || '打开失败', true);
});
$('#btnRefreshKb').addEventListener('click', () => { refreshKb(); toast('已刷新'); });
$('#btnClearKb').addEventListener('click', async () => {
  if (!(await confirmBox('清空知识库？索引、向量和知识库里的资料副本都会被删除；你选过的原始文件不会动。'))) return;
  const r = await api.invoke('kb:clear');
  refreshKb(); $('#kbResult').textContent = '';
  toast('已清空 ' + ((r && r.removed) || 0) + ' 份资料');
});
$('#btnAddKbText').addEventListener('click', async () => {
  const title = await askText('粘贴文本', '资料标题', '未命名资料');
  if (!title) return;
  const text = await askText('粘贴文本', '把内容粘贴到下面（单行也可以，回车提交）', '');
  if (!text) return;
  const r = await api.invoke('kb:addText', { title, text });
  if (r && r.ok) { refreshKb(); toast('已加入知识库'); } else toast((r && r.error) || '失败', true);
});
$('#btnKbSearch').addEventListener('click', async () => {
  const q = $('#kbQuery').value.trim();
  if (!q) return;
  const hits = await api.invoke('kb:search', q);
  $('#kbResult').textContent = (hits || []).map(h => '[' + h.doc.title + '] ' + h.text.slice(0, 300)).join('\n\n---\n\n') || '没有命中';
});

// ---------------------------------------------------------------- 代码

async function loadTree() {
  const r = await api.invoke('workspace:tree', '.');
  if (!r || !r.ok) { toast((r && r.error) || '读取工作区失败', true); return; }
  S.treeRoot = r.root;
  $('#workspacePath').textContent = r.root;
  const box = $('#fileTree');
  box.innerHTML = '';
  renderTreeList(r.items || [], box, 0);
  window._treeData = r.items;
}

function renderTreeList(items, box, level) {
  for (const it of items || []) {
    const el = document.createElement('div');
    el.className = 'tree-item' + (it.dir ? ' dir' : '');
    el.style.paddingLeft = (6 + level * 14) + 'px';
    const arrow = it.dir ? '<span class="tw">▸</span>' : '<span class="tw">·</span>';
    const size = it.dir ? '' : `<span class="sz">${sizeText(it.size)}</span>`;
    el.innerHTML = arrow + `<span class="nm">${esc(it.name)}</span>` + size;
    box.appendChild(el);
    if (!it.dir) {
      el.addEventListener('click', () => openFile(it.path, el));
      continue;
    }
    const kids = document.createElement('div');
    kids.className = 'tree-kids';
    kids.hidden = true;
    box.appendChild(kids);
    renderTreeList(it.children || [], kids, level + 1);
    el.addEventListener('click', () => {
      kids.hidden = !kids.hidden;
      el.querySelector('.tw').textContent = kids.hidden ? '▸' : '▾';
      el.classList.toggle('open', !kids.hidden);
    });
  }
}

async function openFile(rel, el) {
  const r = await api.invoke('workspace:read', rel);
  if (!r || !r.ok) { toast((r && r.error) || '读取失败', true); return; }
  S.editorFile = rel;
  $('#editorName').textContent = rel;
  $('#tabPath').textContent = rel;
  setEditorText(r.text, rel);
  $$('.tree-item').forEach(x => x.classList.remove('sel'));
  if (el) el.classList.add('sel');
  setTimeout(focusEditor, 30);
}

function updateLineNums() { /* Monaco 自带行号与滚动同步 */ }

$('#btnRefreshTree').addEventListener('click', loadTree);
$('#btnOpenWorkspace').addEventListener('click', async () => {
  const r = await api.invoke('workspace:set');
  if (r && r.ok) { S.settings.workspace = r.root; loadTree(); toast('工作区已切换'); }
});
$('#btnNewFile').addEventListener('click', async () => {
  const p = await askText('新建文件', '相对工作区的路径，例如 src/main.js', '');
  if (!p) return;
  const r = await api.invoke('workspace:write', { rel: p, text: '' });
  if (r && r.ok) { loadTree(); openFile(p); } else toast((r && r.error) || '创建失败', true);
});
$('#btnSaveFile').addEventListener('click', async () => {
  if (!S.editorFile) { toast('先打开或新建一个文件'); return; }
  const r = await api.invoke('workspace:write', { rel: S.editorFile, text: getEditorText() });
  if (r && r.ok) toast('已保存'); else toast((r && r.error) || '保存失败', true);
});
$('#btnRunJs').addEventListener('click', async () => {
  const code = getEditorText();
  if (!code.trim()) { toast('编辑器是空的'); return; }
  $('#console').textContent = '运行中…';
  const r = await api.invoke('run:js', { code, cwd: S.treeRoot || S.settings.workspace });
  $('#console').textContent = '退出码 ' + r.code + '\n' + (r.output || '(没有输出)');
});
$('#btnRunCmd').addEventListener('click', async () => {
  const cmd = await askText('运行命令', '在当前工作区执行（Windows cmd）', '');
  if (!cmd) return;
  $('#console').textContent = '运行中…\n> ' + cmd;
  const r = await api.invoke('run:command', { cmd, cwd: S.treeRoot || S.settings.workspace });
  $('#console').textContent += '\n\n退出码 ' + r.code + '\n' + (r.output || '(没有输出)');
});
$('#btnClearOut').addEventListener('click', () => { $('#console').textContent = ''; });

async function askAiAboutFile(kind) {
  if (!S.editorFile) { toast('先打开一个文件', true); return; }
  const code = getEditorText();
  if (!code.trim()) { toast('文件是空的', true); return; }
  const action = { explain: '解释这个文件的整体逻辑、关键函数和潜在坑', fix: '检查这个文件的 bug、边界问题和逻辑漏洞，给出可直接落地的修改', note: '给这个文件补充清晰的中文注释，不要改变原有行为' }[kind];
  switchView('chat');
  $('#input').value = `请${action}。文件：${S.editorFile}\n\n\`\`\`\n${code.slice(0, 22000)}\n\`\`\``;
  autoGrow();
  await send();
}
$('#btnAskExplain').addEventListener('click', () => askAiAboutFile('explain'));
$('#btnAskFix').addEventListener('click', () => askAiAboutFile('fix'));
$('#btnAskNote').addEventListener('click', () => askAiAboutFile('note'));
$('#btnDeleteFile').addEventListener('click', async () => {
  if (!S.editorFile) { toast('先打开一个文件', true); return; }
  if (!(await confirmBox('删除文件「' + S.editorFile + '」？此操作不可撤销。'))) return;
  const r = await api.invoke('workspace:delete', S.editorFile);
  if (r && r.ok) {
    S.editorFile = ''; $('#editorName').textContent = '未打开文件'; $('#tabPath').textContent = '';
    setEditorText('', ''); loadTree(); toast('已删除');
  } else toast((r && r.error) || '删除失败', true);
});

// ---------------------------------------------------------------- 浏览器

function createBrowserTab(url) {
  const id = 't' + Date.now();
  const wv = document.createElement('webview');
  wv.setAttribute('partition', 'persist:browser');
  wv.setAttribute('allowpopups', 'false');
  wv.setAttribute('webpreferences', 'contextIsolation=yes');
  wv.src = url || 'about:blank';
  wv.id = id;
  $('#webviewHost').appendChild(wv);
  const tab = document.createElement('div');
  tab.className = 'btab';
  tab.dataset.id = id;
  tab.innerHTML = `<span class="tt">新标签页</span><span class="x">✕</span>`;
  tab.addEventListener('click', e => {
    if (e.target.classList.contains('x')) { closeBrowserTab(id); return; }
    setActiveTab(id);
  });
  $('#browserTabs').appendChild(tab);
  const st = { id, wv, tab, title: '新标签页', url: url };
  S.browserTabs.push(st);
  setActiveTab(id);
  wv.addEventListener('did-navigate', e => {
    st.url = e.url;
    if (id === S.activeTab) $('#bUrl').value = e.url;
    wv.executeJavaScript('document.title').then(t => { st.title = t || '新标签页'; tab.querySelector('.tt').textContent = st.title.slice(0, 18); }).catch(() => {});
  });
  wv.addEventListener('did-navigate-in-page', e => { if (id === S.activeTab) $('#bUrl').value = e.url; });
  wv.addEventListener('page-title-updated', e => { st.title = e.title; tab.querySelector('.tt').textContent = e.title.slice(0, 18); });
  wv.addEventListener('did-fail-load', e => { if (id === S.activeTab) $('#browserStatus').textContent = '加载失败：' + e.errorDescription; });
  wv.addEventListener('new-window', e => { createBrowserTab(e.url); });
  return st;
}

function setActiveTab(id) {
  S.activeTab = id;
  for (const t of S.browserTabs) {
    t.wv.classList.toggle('active', t.id === id);
    t.tab.classList.toggle('active', t.id === id);
  }
  const t = S.browserTabs.find(x => x.id === id);
  if (t) {
    $('#bUrl').value = t.url || '';
    $('#browserStatus').textContent = '就绪 · 广告拦截已开启';
    wvActions(t);
  }
}
function wvActions(t) {
  const wv = t.wv;
  $('#bBack').onclick = () => { try { wv.goBack(); } catch (_) {} };
  $('#bForward').onclick = () => { try { wv.goForward(); } catch (_) {} };
  $('#bReload').onclick = () => { try { wv.reload(); } catch (_) {} };
  $('#bExternal').onclick = () => { if (t.url) api.invoke('app:openExternal', t.url); };
}
function closeBrowserTab(id) {
  const i = S.browserTabs.findIndex(x => x.id === id);
  if (i < 0) return;
  const t = S.browserTabs[i];
  t.wv.remove(); t.tab.remove();
  S.browserTabs.splice(i, 1);
  if (S.activeTab === id) setActiveTab(S.browserTabs[0] ? S.browserTabs[0].id : null);
}

function browserUrlFromInput(q) {
  q = q.trim();
  if (!q) return '';
  if (/^https?:\/\//i.test(q)) return q;
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(q)) return 'https://' + q;
  const e = encodeURIComponent(q);
  const eng = (S.settings && S.settings.searchEngine) || 'bing';
  if (eng === 'so') return 'https://www.so.com/s?q=' + e;
  if (eng === 'ddg') return 'https://duckduckgo.com/?q=' + e;
  return 'https://www.bing.com/search?q=' + e;
}
function goBrowser() {
  const url = browserUrlFromInput($('#bUrl').value);
  if (!url) return;
  if (!S.activeTab) createBrowserTab(url);
  else { const t = S.browserTabs.find(x => x.id === S.activeTab); t.url = url; t.wv.loadURL(url); }
}
$('#bGo').addEventListener('click', goBrowser);
$('#bUrl').addEventListener('keydown', e => { if (e.key === 'Enter') goBrowser(); });
$('#bNewTab').addEventListener('click', () => createBrowserTab(__dirnameHome()));

// ---------------------------------------------------------------- 启动

async function init() {
  S.info = await api.invoke('app:info');
  S.settings = S.info.settings;
  // 允许代码执行时默认开启工具，避免用户以为“改文件”能用却实际没开；用户仍可手动关闭。
  if (S.settings && S.settings.allowCodeExec !== false) $('#chipAgent').classList.add('on');
  fillSettings();
  refreshModels();
  bindModelLibrary();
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

window.addEventListener('error', e => { toast(e.message, true); });
document.addEventListener('click', e => {
  const a = e.target && e.target.closest ? e.target.closest('a[href^="http"]') : null;
  if (!a) return;
  e.preventDefault();
  api.invoke('app:openExternal', a.href).catch(() => {});
});
window.addEventListener('DOMContentLoaded', init);

