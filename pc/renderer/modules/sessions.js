'use strict';

// 会话列表、历史、回收站。依赖 app.js 提供的 S/api/UI 辅助函数。

function fmtSessionTime(ts) {
  const n = Number(ts) || 0;
  if (!n) return '—';
  return new Date(n).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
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
    const el = addMessage(m.role, m.text || m.content || '', { sources: m.sources || [], kb: m.kb || [], tools: m.tools || [], toolAssert: m.toolAssert || null, searchMeta: m.searchMeta || null, noStore: true, historical: true, ts: m.ts });
    lastWrap = el.wrap;
    lastBody = el.body;
    lastRole = m.role;
    S.messages.push({ role: m.role, text: m.text || m.content || '', sources: m.sources || [], kb: m.kb || [], tools: m.tools || [], toolAssert: m.toolAssert || null, searchMeta: m.searchMeta || null, ts: m.ts });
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
    const created = fmtSessionTime(it.createdAt || it.ts);
    const recent = fmtSessionTime(it.updatedAt || it.ts);
    const meta = `${it.count || 0} 条 · 创建 ${created}` + (recent && recent !== created ? ` · 最近 ${recent}` : '');
    el.innerHTML = `<div class="h-title">${esc(it.title || '新对话')}</div><div class="h-meta">${meta}</div><button class="h-act" data-act="rename" title="重命名">改</button><button class="h-act" data-act="export" title="导出">导出</button><button class="h-del" title="删除">删</button>`;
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
    const created = fmtSessionTime(it.createdAt || it.ts);
    const recent = fmtSessionTime(it.updatedAt || it.ts);
    el.innerHTML = `<div class="ss-title">${esc(it.title || '新对话')}</div>
      <div class="ss-meta"><span title="创建 ${created} · 最近 ${recent}">${it.count || 0} 条 · ${created}</span><button class="ss-del" title="删除">删</button></div>`;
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
