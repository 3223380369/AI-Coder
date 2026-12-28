'use strict';

// 引擎面板领域：引擎注册表、运行时包、GPU 包状态和探测。
// 设置对象仍由 app.js 持有；本模块只通过回调请求写入，不直接依赖设置页结构。
(function () {
  const ROLE_LABEL = { chat: '生成', embed: '嵌入', rerank: '重排', vision: '读图', asr: '语音识别', tts: '语音合成', image: '生图', video: '视频', music: '音乐' };
  const CAP_LABEL = {
    streaming: '流式', tools: '工具调用', thinking: '思考', reasoningEffort: '推理强度',
    embeddings: '向量嵌入', reranking: '重排', vision: '视觉', contextAutoGrow: '自动扩窗',
    offline: '离线', download: '可下载', gpuOffload: 'GPU offload',
  };
  const PACK_STATUS = {
    active: ['当前运行', 'active'],
    installed: ['已安装', ''],
    available: ['可下载', 'warn'],
    'not-installed': ['未安装', ''],
    unsupported: ['硬件/平台不支持', 'warn'],
    missing: ['运行时缺失', 'warn'],
  };

  function createEnginePanel({ api, $, esc, toast, baseName, state, onSettingsChanged, onRuntimeSettings, refreshRoleMatrix }) {
    let snapshot = null;
    let gpuPacks = null;
    let bound = false;

    function capTags(e) {
      const caps = e.capabilities || {};
      return Object.keys(CAP_LABEL)
        .filter(k => caps[k] && caps[k] !== false && caps[k] !== 'none')
        .map(k => {
          const v = caps[k] === true ? CAP_LABEL[k] : CAP_LABEL[k] + ':' + caps[k];
          return '<span class="ec-tag' + (caps[k] === true ? ' on' : '') + '">' + esc(v) + '</span>';
        }).join('');
    }

    function renderEngines() {
      const box = $('#engineList');
      if (!box) return;
      const active = (snapshot && snapshot.active) || {};
      const engines = (snapshot && snapshot.engines) || [];
      box.innerHTML = engines.map(e => {
        const isActive = e.id === active.activeId;
        const roles = (e.roles || []).map(r => ROLE_LABEL[r] || r).join(' · ');
        const detail = e.detail || {};
        const meta = [];
        if (e.transport === 'local') {
          meta.push('运行时：' + (detail.runtimePath ? baseName(detail.runtimePath) : '未找到'));
          meta.push('模型：' + (detail.modelPath ? baseName(detail.modelPath) : '未选择'));
          meta.push('状态：' + (detail.loaded ? ('已加载 · 端口 ' + (detail.port || 0) + ' · ctx ' + (detail.nCtx || 0)) : '未加载'));
        } else {
          meta.push('地址：' + (detail.base || '未填写'));
          meta.push('模型：' + (detail.model || '未填写'));
          meta.push('Key：' + (detail.hasKey ? '已配置' : '未配置'));
        }
        const warn = isActive && active.warnings && active.warnings.length
          ? '<div class="ec-warn">' + esc(active.warnings.join('；')) + '</div>' : '';
        const badge = e.id === 'openai-compat' && !e.ready
          ? '<span class="ec-badge warn">未配置</span>'
          : (isActive ? '<span class="ec-badge active">当前</span>' : '<span class="ec-badge">可用</span>');
        return '<div class="engine-card' + (isActive ? ' active' : '') + '">'
          + '<div class="ec-head"><div><div class="ec-title">' + esc(e.label) + '</div>'
          + '<div class="ec-sub">' + esc(e.vendor || '') + ' · ' + esc(e.transport === 'remote' ? '远程生成' : '本地执行') + '</div></div>' + badge + '</div>'
          + '<div class="ec-desc">' + esc(e.description || '') + '</div>'
          + '<div class="ec-tags"><span class="ec-tag">' + esc(roles) + '</span>' + capTags(e) + '</div>'
          + '<div class="ec-meta">' + meta.map(m => '<span>' + esc(m) + '</span>').join('') + '</div>'
          + warn
          + '<div class="ec-foot"><button class="small-btn" data-engine-use="' + esc(e.id) + '">' + (isActive ? '已选用' : '选用') + '</button></div>'
          + '<div class="ec-hint">' + esc(e.configHint || '') + '</div>'
          + '</div>';
      }).join('') || '<div class="run-empty">没有注册任何引擎</div>';
      box.querySelectorAll('[data-engine-use]').forEach(btn => btn.addEventListener('click', () => {
        const id = btn.dataset.engineUse;
        if (id === 'openai-compat' && !((snapshot && snapshot.engines || []).find(e => e.id === id && e.ready))) {
          toast('先在「远程通道」填写地址和模型名，再选用远程引擎', true);
          const card = $('#card-remote');
          if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
        useEngine(id);
      }));
    }

    async function useEngine(id) {
      const patch = id === 'openai-compat'
        ? { engineId: 'auto', provider: 'remote' }
        : { engineId: 'auto', provider: 'local' };
      let saved;
      try {
        saved = await api.invoke('settings:save', Object.assign({}, state.settings, patch));
      } catch (e) {
        toast('切换引擎失败：' + ((e && e.message) || e), true);
        return;
      }
      if (onSettingsChanged) onSettingsChanged(saved, patch.provider);
      await refresh();
      toast(id === 'openai-compat' ? '已选用远程引擎：工具与文件仍在本机执行' : '已选用本地 llama.cpp 引擎');
    }

    function renderGpuPacks() {
      const box = $('#gpuPackList');
      if (!box) return;
      const r = gpuPacks;
      if (!r) { box.innerHTML = '<div class="run-empty">读取 GPU 包清单…</div>'; return; }
      const gpu = r.gpu || {};
      if (!r.packs || !r.packs.length) { box.innerHTML = '<div class="run-empty">没有 GPU 包清单</div>'; return; }
      box.innerHTML = r.packs.map(p => {
        const [label, cls] = PACK_STATUS[p.status] || [p.status, ''];
        const active = !!p.active;
        const canInstall = p.status === 'available' && p.downloadAvailable;
        let actions = '';
        if (p.id === 'cpu') {
          actions = active ? '<span class="ec-hint">当前为 CPU 运行时</span>' : '<button class="small-btn" data-gpu-pack="cpu" data-gpu-action="activate">切回 CPU</button>';
        } else if (active) {
          actions = '<span class="ec-hint">正在使用此运行时</span><button class="small-btn" data-gpu-pack="' + esc(p.id) + '" data-gpu-action="activate">切回 CPU</button><button class="small-btn" data-gpu-pack="' + esc(p.id) + '" data-gpu-action="remove">删除</button>';
        } else if (p.installed) {
          actions = '<button class="small-btn" data-gpu-pack="' + esc(p.id) + '" data-gpu-action="activate">启用</button><button class="small-btn" data-gpu-pack="' + esc(p.id) + '" data-gpu-action="remove">删除</button>';
        } else if (canInstall) {
          actions = '<button class="small-btn" data-gpu-pack="' + esc(p.id) + '" data-gpu-action="install">下载并安装</button>';
        } else {
          actions = '<button class="small-btn" disabled>不可用</button>';
        }
        const meta = [];
        if (p.runtimeVersion) meta.push(p.runtimeVersion);
        if (p.installedPath) meta.push(baseName(p.installedPath));
        if (p.sizeText) meta.push('包 ' + p.sizeText);
        if (p.vendor && p.vendor !== 'any') meta.push(p.vendor.toUpperCase());
        if (p.hardware && !p.hardware.ok) meta.push(p.hardware.reason);
        return '<div class="engine-card' + (active ? ' active' : '') + '">'
          + '<div class="ec-head"><div><div class="ec-title">' + esc(p.label) + '</div>'
          + '<div class="ec-sub">' + esc(p.backend.toUpperCase()) + ' · ' + esc(p.platform + '/' + p.arch) + '</div></div>'
          + '<span class="ec-badge ' + cls + '">' + esc(label) + '</span></div>'
          + '<div class="ec-desc">' + esc(p.note || '') + '</div>'
          + '<div class="ec-meta">' + meta.map(m => '<span>' + esc(m) + '</span>').join('') + '</div>'
          + (p.sha256 ? '<div class="ec-hint">SHA256 ' + esc(p.sha256.slice(0, 16)) + '…</div>' : '')
          + '<div class="ec-foot">' + actions + '</div>'
          + '</div>';
      }).join('') + (gpu.vendor ? '<div class="unit" style="grid-column:1/-1">检测到 GPU：' + esc(gpu.vendor.toUpperCase()) + (gpu.devices && gpu.devices.length ? ' · ' + esc(gpu.devices[0]) : '') + '</div>' : '');
      box.querySelectorAll('[data-gpu-pack]').forEach(btn => btn.addEventListener('click', () => gpuPackAction(btn.dataset.gpuPack, btn.dataset.gpuAction)));
    }

    async function refreshGpuPacks() {
      try {
        gpuPacks = await api.invoke('engine:packList');
        renderGpuPacks();
      } catch (e) {
        const box = $('#gpuPackList');
        if (box) box.innerHTML = '<div class="run-empty">GPU 包清单读取失败：' + esc((e && e.message) || e) + '</div>';
      }
    }

    async function gpuPackAction(id, action) {
      if (action === 'activate') {
        const r = await api.invoke('engine:packActivate', id);
        if (!r || !r.ok) { toast('切换运行时失败：' + ((r && r.error) || '未知错误'), true); return; }
        if (onRuntimeSettings) onRuntimeSettings(r.settings);
        gpuPacks = r.list;
        renderGpuPacks();
        await refresh();
        if (refreshRoleMatrix) await refreshRoleMatrix(false);
        toast(id === 'cpu' ? '已切回 CPU 运行时；下次加载模型生效' : '已启用 GPU 运行时；下次加载模型生效');
        return;
      }
      if (action === 'remove') {
        const r = await api.invoke('engine:packRemove', id);
        if (!r || !r.ok) { toast('删除失败：' + ((r && r.error) || '未知错误'), true); return; }
        gpuPacks = r.list;
        renderGpuPacks();
        await refresh();
        toast('GPU 包已删除');
        return;
      }
      if (action === 'install') {
        const hint = $('#gpuPackProgress');
        if (hint) hint.textContent = '准备下载…';
        const r = await api.invoke('engine:packInstall', id);
        if (!r || !r.ok) { if (hint) hint.textContent = '安装失败：' + ((r && r.error) || '未知错误'); toast('GPU 包安装失败：' + ((r && r.error) || '未知错误'), true); return; }
        gpuPacks = r.list;
        if (hint) hint.textContent = '安装完成 · SHA256 与文件大小已校验 · 可点“启用”';
        renderGpuPacks();
        toast('GPU 运行时已安装并通过校验');
      }
    }

    async function probe() {
      const hint = $('#engineProbeHint');
      const active = (snapshot && snapshot.active) || {};
      if (!active.activeId) { toast('还没有活动引擎', true); return; }
      if (hint) hint.textContent = '探测中…';
      let r;
      try {
        r = await api.invoke('engine:probe', active.activeId);
      } catch (e) {
        if (hint) hint.textContent = '探测失败：' + ((e && e.message) || e);
        return;
      }
      if (!hint) return;
      if (!r || !r.ok) {
        hint.textContent = '探测失败：' + ((r && r.error) || '未知错误');
        return;
      }
      if (r.transport === 'local') {
        hint.textContent = '运行时 ' + (r.runtimeExists ? '就绪' : '缺失')
          + ' · ' + (r.loaded ? ('已加载端口 ' + r.port + ' · ctx ' + r.nCtx) : '未加载')
          + ' · ' + (r.error || 'GPU 设备已读取');
      } else {
        hint.textContent = 'HTTP ' + r.status + ' · 返回 ' + (r.models || []).length + ' 个模型'
          + (r.modelFound ? ' · 已找到 ' + r.configuredModel : '');
      }
    }

    async function refresh() {
      const box = $('#engineList');
      if (!box) return;
      let r;
      try {
        r = await api.invoke('engine:list');
      } catch (e) {
        box.innerHTML = '<div class="run-empty">引擎注册表读取失败：' + esc((e && e.message) || e) + '</div>';
        return;
      }
      if (!r || !r.ok) {
        box.innerHTML = '<div class="run-empty">引擎注册表读取失败：' + esc((r && r.error) || '未知错误') + '</div>';
        return;
      }
      snapshot = r;
      const foot = $('#footEngine');
      if (foot && r.active) foot.textContent = (r.active.label || '引擎') + ' · ' + (r.active.transport === 'remote' ? '远程' : '本地');
      const pill = $('#modelPillText');
      const dot = $('#modelDot');
      if (pill && r.active) {
        pill.textContent = r.active.transport === 'remote'
          ? '远程 · ' + (r.active.model || '未填模型')
          : '本地引擎 · ' + (r.active.ready ? '可用' : '未就绪');
        if (dot) dot.className = r.active.transport === 'remote' || (r.active.detail && r.active.detail.loaded) ? 'dot ready' : 'dot';
      }
      const sm = $('#statusModel');
      if (sm && r.active) {
        const d = r.active.detail || {};
        sm.textContent = r.active.transport === 'remote'
          ? '远程生成 · 本地空闲'
          : (d.loaded ? '本地模型已加载' : '本地模型未加载');
      }
      renderEngines();
      refreshGpuPacks();
    }

    function bind() {
      if (bound) return;
      bound = true;
      const probeBtn = $('#btnEngineProbe');
      if (probeBtn) probeBtn.addEventListener('click', probe);
      api.on('engine:packProgress', d => {
        const el = $('#gpuPackProgress');
        if (!el) return;
        const pct = Number(d && d.percent) || 0;
        const file = (d && d.file) || '';
        const phase = d && d.phase === 'extract' ? '解压校验' : d && d.phase === 'download-cudart' ? '下载 CUDA 运行库' : d && d.phase === 'extract-cudart' ? '解压 CUDA 运行库' : '下载';
        el.textContent = phase + (file ? ' · ' + file : '') + ' · ' + pct + '%';
      });
    }

    function isRemoteActive() {
      return !!(snapshot && snapshot.active && snapshot.active.transport === 'remote');
    }

    function gpuBackend() {
      const active = ((gpuPacks && gpuPacks.packs) || []).find(p => p.active);
      return (active && active.backend) || 'custom';
    }

    return { bind, refresh, isRemoteActive, gpuBackend };
  }

  window.createEnginePanel = createEnginePanel;
})();
