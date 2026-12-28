'use strict';
// 设置面板：模型库、扩散/视频/音频状态、模型目录、项目记忆、MCP 白名单、技能包，以及这些区域的交互绑定。
// 从 app.js 整块迁出；仍在同一页面全局作用域内，函数名与原来一致，调用点无需改动。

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
// ---- 环境自检：逐项查真实文件与真实命令，能补的补，补不了的写清怎么装 ----
function renderEnvReport(r) {
  const box = $('#envCheckBox');
  const at = $('#envCheckAt');
  if (!box) return;
  if (!r || r.error) { box.textContent = '× 自检失败：' + ((r && r.error) || '未知原因'); return; }
  const lines = [];
  for (const it of r.items || []) {
    // 带「说明」的是按需组件：缺了只影响那一项，不能说成“相关功能会报错”，那是吓人。
    const optional = !!(it.extra && String(it.extra).trim());
    const mark = it.ok === true ? '✓' : (it.ok === false ? (optional ? '·' : '×') : '·');
    let line = mark + ' ' + it.name + '（' + it.feature + '）';
    if (it.ok === false) {
      line += optional
        ? '\n    状态：没装。只少这一项能力，其他功能不受影响。怎么补：' + it.how
        : '\n    状态：缺失，这一项相关功能会报错。怎么补：' + it.how;
    } else if (it.detail && it.detail !== '需要点「立即自检」才会真去探') line += '：' + String(it.detail).slice(0, 90);
    if (it.extra) line += '\n    说明：' + it.extra;
    lines.push(line);
  }
  box.textContent = lines.join('\n');
  if (at) at.textContent = '上次自检：' + new Date(r.at || Date.now()).toLocaleString('zh-CN');
}

$('#btnEnvCheck') && $('#btnEnvCheck').addEventListener('click', async () => {
  const box = $('#envCheckBox');
  if (box) box.textContent = '正在逐项检查……容器和显卡驱动会真的调命令，等几秒。';
  try { renderEnvReport(await api.invoke('env:check', {})); }
  catch (e) { if (box) box.textContent = '× 自检失败：' + e.message; }
});

// 检查更新：只查版本号，查到新版给个下载地址，不自动下载、不自动安装。
$('#btnUpdateCheck') && $('#btnUpdateCheck').addEventListener('click', async () => {
  const box = $('#updateResult');
  if (box) box.textContent = '正在问更新服务器……';
  let r;
  try { r = await api.invoke('update:check'); } catch (e) { r = { ok: false, error: e.message }; }
  if (!r || !r.ok) {
    if (box) box.textContent = '× ' + ((r && r.error) || '没查到，可能是网络不通');
    return;
  }
  if (r.same) {
    if (box) box.textContent = '✓ 已经是最新版（' + r.latest + '），不用动。';
    return;
  }
  if (r.newer) {
    if (box) box.textContent = '有新版本 ' + r.latest + '（你现在 ' + r.current + '）。点这里下载：' + (r.url || '');
    if (r.url) {
      const a = document.createElement('a');
      a.href = '#';
      a.textContent = '打开下载页';
      a.style.marginLeft = '6px';
      a.addEventListener('click', (ev) => { ev.preventDefault(); api.invoke('update:open', r.url); });
      if (box) { box.textContent = '有新版本 ' + r.latest + '（你现在 ' + r.current + '）。'; box.appendChild(a); }
    }
    return;
  }
  if (box) box.textContent = '服务器上的版本（' + r.latest + '）比你现在这个还旧，不用更新。';
});

$('#btnEnvRepairAll') && $('#btnEnvRepairAll').addEventListener('click', async () => {
  const box = $('#envCheckBox');
  let r;
  try { r = await api.invoke('env:check', {}); } catch (e) { if (box) box.textContent = '× 自检失败：' + e.message; return; }
  const all = (r && r.items) || [];
  const todo = all.filter(x => x.ok === false && x.fix === 'download');
  const manual = all.filter(x => x.ok === false && x.fix !== 'download');
  if (!todo.length) {
    if (box) box.textContent = manual.length
      ? '没有能自动补的项。需要手动装的：' + manual.map(x => x.name).join('、') + '\n' + manual.map(x => '· ' + x.name + '：' + x.how).join('\n')
      : '所有能自动补的项都齐了。';
    return;
  }
  const done = [];
  for (const it of todo) {
    if (box) box.textContent = '正在补：' + it.name + '……要联网下载，几十兆，别关窗口。';
    let one;
    try { one = await api.invoke('env:repair', it.id); } catch (e) { one = { ok: false, error: e.message }; }
    done.push((one && one.ok ? '✓ ' : '× ') + it.name + (one && one.ok ? ' 已补好并登记' : '：' + ((one && (one.error || one.hint)) || '失败')));
  }
  if (manual.length) done.push('', '还需要手动装：' + manual.map(x => x.name).join('、'));
  if (box) box.textContent = done.join('\n') + '\n\n补完重新点「立即自检」复核一遍。';
});

// 启动九秒后主进程会推一次快速自检结果：缺东西就挂提示，不打断当前工作。
api.on('env:report', (r) => {
  if (!r || !r.items) return;
  renderEnvReport(r);
  const miss = (r.items || []).filter(x => x.ok === false);
  if (miss.length && typeof window.toast === 'function') {
    try { window.toast('环境自检发现 ' + miss.length + ' 项缺失，可在设置页「环境自检」里补齐'); } catch (_) {}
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
$('#btnWebLoginOpen').addEventListener('click', async () => {
  const out = $('#webLoginOut'), hint = $('#webLoginHint');
  out.textContent = '';
  out.classList.remove('hidden');
  hint.textContent = '正在打开登录窗口…';
  try {
    const r = await api.invoke('weblogin:open', '');
    out.textContent = (r && r.output) || '';
    hint.textContent = r && r.ok ? '登录窗口已打开，登录完关掉窗口就行' : ((r && r.output) || '打不开登录窗口');
    if (r && r.ok) toast('登录窗口已打开，请在弹出的浏览器里登录');
  } catch (e) {
    hint.textContent = '打开失败：' + e.message;
  }
});
$('#btnWebLoginStatus').addEventListener('click', async () => {
  const out = $('#webLoginOut'), hint = $('#webLoginHint');
  out.textContent = '';
  out.classList.remove('hidden');
  hint.textContent = '正在查已有的登录状态…';
  try {
    const r = await api.invoke('weblogin:status', {});
    out.textContent = (r && r.output) || '';
    hint.textContent = r && r.ok ? '上面是现在存着登录状态的站点' : ((r && r.output) || '查不到');
  } catch (e) {
    hint.textContent = '查询失败：' + e.message;
  }
});
$('#btnWebLoginClear').addEventListener('click', async () => {
  const out = $('#webLoginOut'), hint = $('#webLoginHint');
  out.textContent = '';
  out.classList.remove('hidden');
  hint.textContent = '正在清空…';
  try {
    const r = await api.invoke('weblogin:clear', {});
    out.textContent = (r && r.output) || '';
    hint.textContent = r && r.ok ? '已清空，需要重新登录' : ((r && r.output) || '清空失败');
  } catch (e) {
    hint.textContent = '清空失败：' + e.message;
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
      hint.textContent = (r && r.error) || '需要重启电脑一次，重启后再点这个按钮';
      toast('要重启电脑，重启后再点一次');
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
$('#btnNetChannels').addEventListener('click', async () => {
  const out = $('#netChannelsOut');
  const hint = $('#netChannelsHint');
  out.classList.remove('hidden');
  out.textContent = '正在读取各条通道的实际状态…（要探一次容器，可能等几秒）';
  hint.textContent = '正在探测，请稍等';
  const r = await api.invoke('net:channels');
  if (!r || r.ok === false) {
    out.textContent = (r && r.error) || '读取失败';
    hint.textContent = '读取失败，可稍后重试';
    return;
  }
  out.textContent = r.text;
  hint.textContent = '以上就是当前真实状态，开关改了要重新点一次';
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


// 脚本执行到末尾才会置位；用于启动自检，确认整块代码没有在中途抛错中断。
window.__settingsPanelReady = true;
