// 对话流程：发送、停止、新会话、欢迎卡、运行状态和流事件。
// 滚动与渲染细节由 app.js 注入；这里只维护会话状态和事件顺序。
function createChatFlow({
  api, $, $$, esc, state, toast, switchView,
  addMessage, md, cleanForDisplay, renderKbSources, renderToolMedia,
  renderTrajectory, ensureToolChip, attachToolDetail,
  scrollBottom, nearBottom, followStreamOn, scheduleStreamRender,
  renderAttachments, autoGrow, refreshSessionSidebar, isRemoteActive,
}) {
function isProcessPlaceholder(text) {
  const s = String(text || '').trim();
  return /(已读取|已抓取|已搜索|命中页正文|命中页面|正在读取|正在抓取)/.test(s) && s.length <= 120;
}

// 状态栏的上下文占用：窗口大小 + 本轮占用百分比；快满时换色提醒，避免用户以为还能一直聊。
function showContextUsage(c) {
  const el = $('#statusCtx');
  if (!el || !c) return;
  const pct = Number(c.pct) || 0;
  const nCtx = Number(c.nCtx) || 0;
  el.textContent = 'ctx ' + nCtx + ' · ' + pct + '%' + (c.source === 'estimate' ? '（估）' : '');
  el.title = '本轮约 ' + (c.used || 0) + ' tokens / 窗口 ' + nCtx
    + '，占 ' + pct + '%'
    + (c.source === 'estimate' ? '（按历史消息估算，推理服务没回用量）' : '（推理服务返回的真实用量）');
  const warnPct = Number((state.settings && state.settings.ctxWarnPct) || 85);
  el.classList.toggle('ctx-warn', pct >= warnPct);
  // 越线不只是变色：第一次越线明确说清接下来会发生什么，避免用户以为还能无限聊。
  if (pct >= warnPct && !showContextUsage.warned) {
    showContextUsage.warned = true;
    try {
      toast('上下文已用到 ' + pct + '%（窗口 ' + nCtx + '）。继续对话会自动尝试扩窗；扩不动时会压缩早期内容，保留目标、文件和未完成项。');
    } catch (_) {}
  }
  // 扩窗或开新会话后占用回落，重新允许提醒。
  if (pct < warnPct - 5) showContextUsage.warned = false;
}


function clearChat() {
  $('#messages').innerHTML = '';
  state.messages = [];
}

function renderWelcome() {
  $('#messages').innerHTML = `
    <div class="welcome" id="welcome">
      <div class="welcome-kicker">LOCAL WORKSPACE</div>
      <div class="welcome-title">今天想做什么？</div>
      <div class="welcome-sub" id="welcomeSub">${state.settings && state.settings.chatModel ? '模型已选：' + esc(state.settings.chatModel.split(/[\\/]/).pop()) + '。直接说需求，或点下面的快捷入口。' : '选择一个模型，然后直接说需求。文件可读可写，联网前会明确提示。'}</div>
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
  if (state.streaming) { toast('正在生成，先停止'); return; }
  const r = await api.invoke('sessions:new');
  state.sessionId = r.id;
  clearChat();
  renderWelcome();
  state.currentSources = [];
  $('#chatTitle').textContent = '新对话';
  refreshSessionSidebar();
  toast('已开启新对话');
}



async function send() {
  if (state.streaming) return;
  const input = $('#input');
  const text = input.value.trim();
  if (!text && state.attachments.length === 0) return;
  const remoteActive = isRemoteActive();
  if (!remoteActive && (!state.settings || !state.settings.chatModel)) {
    toast('还没有选择模型，去「设置 → 模型」选一个 GGUF 文件', true);
    switchView('settings');
    return;
  }
  if (!remoteActive && !$('#modelDot').classList.contains('ready')) {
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
  const history = state.messages.filter(m => m.role !== 'system').map(m => ({ role: m.role, text: m.text }));
  const attachments = state.attachments.slice();
  input.value = '';
  autoGrow();
  state.attachments = [];
  renderAttachments();
  if ($('#welcome')) $('#welcome').remove();
  runReset();
  runState('思考中', 'running');

  addMessage('user', text || '[附件]', { sources: [] });
  if ($('#chatTitle').textContent === '新对话' && text) $('#chatTitle').textContent = text.slice(0, 48);
  const id = 'r' + Date.now();
  state.streamId = id;
  state.streaming = true;
  state.stopped = false;
  $('#btnSend').classList.add('hidden');
  $('#btnStop').classList.remove('hidden');
  $('#input').disabled = false;

  const assistant = addMessage('assistant', '', { sources: [], noStore: true });
  assistant.body.innerHTML = '<p><span class="cursor"></span></p>';
  followStreamOn();
  const assistantMsg = { role: 'assistant', text: '', sources: [], tools: [], ts: assistant.ts };
  state.messages.push(assistantMsg);
  const aid = id;
  state.assistants.set(aid, { el: assistant, msg: assistantMsg, content: '', best: '', thinking: '', streamingDone: false, renderRaf: 0 });

  const useResearch = $('#chipResearch').classList.contains('on');
  const useKb = $('#chipKb').classList.contains('on');
  const agentMode = $('#chipAgent').classList.contains('on');
  try {
    const r = await api.invoke('chat:send', {
      id, sessionId: state.sessionId, history, text,
      useResearch, useKb, agentMode,
      attachments,
    });
    const a = state.assistants.get(aid);
    if (a) {
      if (r && r.error && !a.content) {
        a.el.body.innerHTML = '<span style="color:#ff9b9b">' + esc(r.error) + '</span>';
        assistantMsg.text = r.error;
      }
      state.assistants.delete(aid);
    }
  } catch (e) {
    const a = state.assistants.get(aid);
    if (a) a.el.body.innerHTML = '<span style="color:#ff9b9b">' + esc(e.message) + '</span>';
    state.lastRunError = true;
    runState('失败', '');
    toast(e.message, true);
  } finally {
    state.streaming = false;
    $('#btnSend').classList.remove('hidden');
    $('#btnStop').classList.add('hidden');
    // 用户主动停的，不能再显示“完成”：那会把“我中断了”说成“任务做完了”。
    if (state.stopped) { runState('已停止', ''); state.stopped = false; }
    else runState(state.lastRunError ? '失败' : '完成', state.lastRunError ? '' : 'ok');
    state.lastRunError = false;
    if (state.followStream || nearBottom()) scrollBottom();
    if (state.sessionId) {
      await api.invoke('sessions:save', { id: state.sessionId, messages: state.messages.filter(m => m.role !== 'system'), title: state.messages.find(m => m.role === 'user') ? state.messages.find(m => m.role === 'user').text.slice(0, 20) : '新对话' });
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
  row.innerHTML = `<div class="rs-line"><span class="rs-name">${esc(toolLabel(name) || '工具')}</span><span class="rs-meta">${esc(ok === false ? '失败' : ok === true ? '完成' : '执行中')}</span></div>${meta ? `<div class="rs-meta">${esc(meta)}</div>` : ''}`;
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


function handleEvent(ev) {
  const a = state.assistants.get(ev.id);
  if (!a) return;
  if (ev.type === 'delta') {
    runState('生成中', 'running');
    a.content = cleanForDisplay(ev.text || '');
    if (a.content.trim() && !isProcessPlaceholder(a.content) && a.content.length > (a.best || '').length) a.best = a.content;
    scheduleStreamRender(a);
  } else if (ev.type === 'thinking') {
    a.thinking = ev.text || '';
    if (state.settings && state.settings.showThinking === false) return;
    let th = a.el.bub.querySelector('.thinking-box');
    if (!th) {
      th = document.createElement('details');
      th.className = 'thinking-box';
      th.open = true;
      th.innerHTML = '<summary>思考过程</summary><pre></pre>';
      a.el.bub.insertBefore(th, a.el.body);
    }
    th.querySelector('pre').textContent = localizeToolText(a.thinking.slice(-2500));
  } else if (ev.type === 'tool') {
    if (ev.tool && ev.tool.trajectory) {
      renderTrajectory(a.el.bub, ev.tool);
      const traj = ev.tool.trajectory;
      runState(traj.status === 'done' ? '已闭环' : traj.status === 'failed' ? '未闭环' : '执行中', traj.status === 'done' ? 'ok' : traj.status === 'failed' ? 'fail' : 'running');
      const old = a.msg.tools.findIndex(t => t && t.id === ev.tool.id);
      if (old >= 0) a.msg.tools[old] = ev.tool; else a.msg.tools.push(ev.tool);
      return;
    }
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
    chip.textContent = '🔧 ' + toolLabel(chip.dataset.tool) + (ev.tool && ev.tool.result ? (ev.tool.result.ok ? ' · 完成' : ' · 失败') : ' · 执行中');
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
    state.currentSources = ev.items || [];
    const src = document.createElement('div');
    src.className = 'sources';
    src.innerHTML = (ev.items || []).map((s, i) => `<div class="src"><b>[${i + 1}]</b> <a href="${esc(s.url)}" target="_blank">${esc(s.title)}</a></div>`).join('');
    a.el.bub.appendChild(src);
    a.msg.sources = ev.items || [];
  } else if (ev.type === 'done') {
    if (ev.context) showContextUsage(ev.context);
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
      if (last && last.result && last.result.ok) a.content = '工具“' + toolLabel(last.name) + '”已执行完成。\n\n' + String(last.result.output || '');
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
    // 本轮联网台账：让“到底搜没搜、搜到几条”变成界面上看得见的事实，
    // 不再只靠模型自己说“我查了最新资料”。
    if (ev.searchMeta && Number(ev.searchMeta.calls) > 0 && !a.el.bub.querySelector('.search-meta')) {
      const sm = ev.searchMeta;
      const row = document.createElement('div');
      row.className = 'search-meta' + (Number(sm.items) > 0 ? '' : ' bad');
      const ch = Array.isArray(sm.channels) && sm.channels.length ? '（' + sm.channels.slice(0, 4).join('、') + '）' : '';
      row.textContent = Number(sm.items) > 0
        ? '🌐 本轮联网：发起 ' + sm.calls + ' 次检索，拿到 ' + sm.items + ' 条资料' + ch
        : '🌐 本轮联网：发起 ' + sm.calls + ' 次检索，没有拿到可用资料';
      a.el.bub.appendChild(row);
      a.msg.searchMeta = sm;
    }
    if (ev.validation && ev.sources && ev.sources.length) {
      const v = ev.validation;      const cls = v.ok ? (v.issues && v.issues.length ? 'warn' : '') : 'bad';
      const chip = document.createElement('div');
      chip.className = 'validation ' + cls;
      // 这个标记只说明“编号没越界、链接指向本轮真抓到的页面、正文抓到了”，
      // 不说明页面内容跟问题对口。以前写“引用已核验”容易让人以为内容也核过，改说清楚。
      chip.textContent = (v.ok ? '✓ 编号与链接有效（内容是否对口请看上面来源标题）' : '⚠ 引用需复核') + (v.issues && v.issues.length ? '：' + v.issues.slice(0, 3).join('；') : '');
      a.el.bub.appendChild(chip);
    }
    // 本轮到底有没有真执行工具：模型自述的工具结果必须和真实执行对得上
    if (ev.toolAssert && ev.toolAssert.level && ev.toolAssert.level !== 'none' && !a.el.bub.querySelector('.tool-assert')) {      const ta = document.createElement('div');
      ta.className = 'tool-assert' + (ev.toolAssert.level === 'warn' ? ' bad' : '');
      ta.textContent = ev.toolAssert.note || '';
      a.el.bub.appendChild(ta);
      a.msg.toolAssert = ev.toolAssert;
    }
    // 本轮失败归因：告诉用户该改哪里（装东西 / 改代码 / 调提示词 / 补工具），不是只丢一句报错。
    if (ev.diagnosis && ev.diagnosis.failed > 0 && !a.el.bub.querySelector('.diag-chip')) {
      const dg = document.createElement('div');
      dg.className = 'tool-chip diag-chip';
      dg.textContent = '🔧 ' + String(ev.diagnosis.note || '');
      a.el.bub.appendChild(dg);
      const items = (ev.diagnosis.items || []).slice(0, 5);
      if (items.length) {
        const list = document.createElement('div');
        list.className = 'diag-list';
        list.innerHTML = items.map(x => '<div>· <b>' + esc(x.tool || '未知动作') + '</b>：' + esc(x.why || '')
          + (x.error ? '<span class="diag-err">（' + esc(String(x.error).slice(0, 90)) + '）</span>' : '') + '</div>').join('');
        a.el.bub.appendChild(list);
      }
      a.msg.diagnosis = ev.diagnosis;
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
      const pu = ev.usage.prompt_tokens, cu = ev.usage.completion_tokens, tu = ev.usage.total_tokens;
      const tokText = (pu !== undefined && cu !== undefined) ? `${pu} + ${cu} = ${tu}` : `${tu || 0}`;
      u.textContent = `tokens ${tokText} · ${ev.usage.predicted_per_second ? Number(ev.usage.predicted_per_second).toFixed(1) + ' tok/s' : ''}`;
      a.el.bub.appendChild(u);
    }
    state.assistants.delete(ev.id);
    state.streaming = false;
    runState('完成', 'ok');
    $('#btnSend').classList.remove('hidden');
    $('#btnStop').classList.add('hidden');
    // 长回答/研究轨迹完成后，若仍停在底部，用户只能看到末尾的工具记录，看不到结论。
    // 直接在正文块上加锚点：研究轨迹和来源都在正文前后，滚正文开头才能看到结论；
    // 用户主动用滚轮/触摸翻过页时不打断阅读。
    const msgs = $('#messages');
    if (a.el.body && a.el.body.scrollHeight > msgs.clientHeight * 0.5) {
      if (!state.userScrolled) a.el.body.scrollIntoView({ block: 'start' });
      else scrollBottom();
    } else {
      scrollBottom();
    }
    // 深研的最终结论由后端落盘，SSE 的 done.text 偶尔为空/只有过程占位，屏幕会停在轨迹。
    // 以已保存的会话正文为准回填一次，保证“完成”后正文和结论真实可见，而不是只看到来源列表。
    setTimeout(async () => {
      try {
        const rows = await api.invoke('sessions:get', state.sessionId);
        const stored = (Array.isArray(rows) ? rows : []).slice().reverse().find(m => m && m.role === 'assistant');
        const text = String((stored && stored.text) || '');
        if (text.length > 200 && a.el.body && !a.el.body.textContent.includes(text.slice(0, 40))) {
          a.content = text;
          a.msg.text = text;
          a.el.body.innerHTML = md(text);
          a.lastRendered = text;
        }
        if (!state.userScrolled && a.el.body && a.el.body.scrollHeight > msgs.clientHeight * 0.5) {
          a.el.body.scrollIntoView({ block: 'start' });
        }
      } catch (_) {}
    }, 600);
  } else if (ev.type === 'error') {
    a.el.body.innerHTML = '<span style="color:#ff9b9b">' + esc(ev.error || '出错了') + '</span>';
    a.msg.text = ev.error || '出错了';
    // 出错时也把归因给出来：报错原文通常看不出该改哪里。
    if (ev.diagnosis && ev.diagnosis.failed > 0 && !a.el.bub.querySelector('.diag-chip')) {
      const dg = document.createElement('div');
      dg.className = 'tool-chip diag-chip';
      dg.textContent = '🔧 ' + String(ev.diagnosis.note || '');
      a.el.bub.appendChild(dg);
      a.msg.diagnosis = ev.diagnosis;
    }
    state.assistants.delete(ev.id);
    state.streaming = false;
    runState('失败', '');
    $('#btnSend').classList.remove('hidden');
    $('#btnStop').classList.add('hidden');
  }
}

  // 点停止时立刻把界面收干净，不等后端把审批框或工具走完。
  // 原来只发中止信号：后端卡在工具审批上时，气泡会一直挂着生成中的光标，
  // 看上去像没停住，用户只能等审批框自己消失。
  function stopStreaming() {
    const id = state.streamId;
    if (!id) return;
    state.stopped = true;
    state.streamId = '';
    state.streaming = false;
    $$('.cursor').forEach(c => c.remove());
    for (const a of state.assistants.values()) {
      if (a.renderRaf) { cancelAnimationFrame(a.renderRaf); a.renderRaf = 0; }
      const txt = String(a.content || '').trim();
      if (!txt) a.el.body.innerHTML = '<p style="color:#9aa4b2">已停止生成</p>';
      a.el.bub.querySelectorAll('.tool-chip.pending').forEach(x => {
        x.classList.remove('pending');
        x.textContent = x.textContent.replace(' · 执行中', ' · 已停止');
      });
      if (a.msg && !a.msg.text) a.msg.text = txt || '已停止生成';
    }
    state.assistants.clear();
    $('#btnSend').classList.remove('hidden');
    $('#btnStop').classList.add('hidden');
    runState('已停止', '');
  }

  return { send, newChat, clearChat, renderWelcome, retryMessage, handleEvent, stopStreaming };
}

if (typeof window !== 'undefined') window.createChatFlow = createChatFlow;
