'use strict';

// 模型角色与搭配建议领域：角色矩阵、文件状态、哈希/加载自检、推荐组合与一键填充路由。
// 设置对象由 app.js 持有；本模块通过 collectSettings/onSettingsApplied 回调写回。
(function () {
  const STATUS_META = {
    ready: ['文件就绪', 'on'],
    running: ['运行中', 'on'],
    warning: ['有文件但缺 mmproj', 'warn'],
    missing: ['文件缺失', 'err'],
    unconfigured: ['未配置', ''],
    'api-ready': ['接口就绪', 'ext'],
    'missing-config': ['缺接口地址', 'err'],
    system: ['系统语音', 'on'],
  };

  function createModelRolesPanel({ api, $, esc, toast, state, collectSettings, onSettingsApplied }) {
    let roleMatrix = null;
    let advice = null;
    let bound = false;

    function renderLatestPlan(latest) {
      const box = $('#latestPlan');
      if (!box) return;
      if (!latest || !latest.ok) {
        box.innerHTML = '<div class="run-empty">最新搭配评估失败：' + esc((latest && latest.error) || '未知错误') + '</div>';
        return;
      }
      const stateMap = { installed: ['已安装', 'on'], missing: ['待下载', 'miss'], builtin: ['系统内置', ''], reuse: ['复用主模型', ''], external: ['外部', 'ext'] };
      box.innerHTML = '';
      for (const x of latest.roles || []) {
        const [label, cls] = stateMap[x.status] || ['待下载', 'miss'];
        const card = document.createElement('div');
        card.className = 'plan-card';
        card.title = x.altWhy || '';
        card.innerHTML = `<div class="pc-head"><span class="pc-role">${esc(x.title)}</span><span class="pc-state ${cls}">${label}</span></div>
          <div class="pc-model">${esc(x.label)}</div>
          <div class="pc-near">${x.runtime === 'reuse' ? '按需复用主模型，不额外占用内存' : esc(x.runtime) + ' · ' + esc(x.license) + ' · 峰值约 ' + x.memGB + 'GB'}</div>
          ${x.found && x.status !== 'installed' ? `<div class="pc-near">本机同族：${esc(x.shown)}</div>` : ''}
          ${x.alt ? `<div class="pc-alt">次级：${esc(x.alt)}</div>` : ''}
          <div class="pc-why">${esc(x.why)}</div>
          ${x.downloadUrl ? `<a class="pc-link" href="${esc(x.downloadUrl)}" target="_blank" rel="noreferrer">下载 / 查看源文件</a>` : ''}`;
        box.appendChild(card);
      }
    }

    function renderModelPlan(r) {
      const box = $('#modelPlan');
      if (!box) return;
      const stateMap = { installed: ['已安装', 'on'], missing: ['推荐·待下载', 'miss'], nearby: ['同族可用', 'miss'], reuse: ['复用主模型', ''], external: ['外部/需 GPU', 'ext'] };
      box.innerHTML = '';
      for (const x of r.roles || []) {
        const [label, cls] = stateMap[x.status] || ['—', ''];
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
      const s = state.settings || {};
      if (title === '检索重排') {
        const model = String(s.rerankModel || '').trim();
        if (!model) return null;
        return { role: 'rerank', model: model.split(/[\\/]/).pop(), mmproj: '' };
      }
      const map = {
        '代码子任务': ['coderEngine', 'coderModel', 'coderMmproj', 'coder'],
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
      if (engine !== 'auto' && engine !== role) return null;
      return { role, model: model.split(/[\\/]/).pop(), mmproj: s[mmprojKey] ? String(s[mmprojKey]).split(/[\\/]/).pop() : '' };
    }

    function renderSpecialPlan(list) {
      const box = $('#specialPlan');
      if (!box) return;
      box.innerHTML = '';
      const stateMap = { installed: ['已安装/可用', 'on'], missing: ['待配置', 'miss'], reuse: ['复用', ''], external: ['外部服务', 'ext'], builtin: ['系统内置', 'on'] };
      const engineText = { auto: '自动', main: '主模型', aux: '辅助多模态', vision: '专用视觉', asr: '专用语音', translate: '专用翻译', music: '专用音乐', api: '外部 API', sapi: '系统语音', rerank: '本地重排', rules: '规则打分' };
      for (const x of list || []) {
        const act = specialActual(x.title);
        const [label, cls] = act ? ['已配置/可用', 'on'] : (stateMap[x.status] || ['—', '']);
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

    function roleStatusMeta(status) {
      return STATUS_META[status] || [status || '未知', ''];
    }

    function renderRoleMatrix(r) {
      const box = $('#roleMatrix');
      const hint = $('#roleMatrixHint');
      if (!box) return;
      if (!r || !Array.isArray(r.roles)) {
        box.innerHTML = '<div class="run-empty">角色矩阵不可用</div>';
        if (hint) hint.textContent = (r && r.error) || '';
        return;
      }
      box.innerHTML = '';
      for (const x of r.roles) {
        const [label, cls] = roleStatusMeta(x.status);
        const el = document.createElement('div');
        el.className = 'role-cell' + (x.status === 'missing' || x.status === 'missing-config' ? ' bad' : x.status === 'warning' ? ' warn' : '');
        const meta = [];
        if (x.engineLabel) meta.push(x.engineLabel);
        else if (x.engine && x.engine !== 'auto') meta.push(x.engine);
        if (x.sizeText) meta.push(x.sizeText);
        if (x.mmSizeText) meta.push('mmproj ' + x.mmSizeText);
        if (x.running && x.service && x.service.port) meta.push('端口 ' + x.service.port);
        else if (x.port) meta.push('端口 ' + x.port);
        let model;
        if (x.id === 'tts' && x.status === 'system') model = 'Windows 系统语音 · 未接 API';
        else if (x.id === 'musicgen' && !x.configured) model = '未接 MusicGen / ACE-Step 服务';
        else if (x.id === 'image') model = x.note || x.apiUrl || '未接图片生成服务';
        else if (x.id === 'video') model = x.note || '未配置本地视频扩散';
        else model = x.modelName || x.apiUrl || (x.configured ? '已配置' : (x.fallback ? '未单独配置，复用 ' + x.fallback.label : x.desc));
        if (x.id === 'tts' || x.id === 'musicgen' || x.id === 'image' || x.id === 'video') meta.length = 0;
        const actions = [];
        if (x.hashable) actions.push(`<button class="role-action" data-role-hash="${esc(x.id)}" data-hash-which="model">模型哈希</button>`);
        if (x.mmHashable) actions.push(`<button class="role-action" data-role-hash="${esc(x.id)}" data-hash-which="mmproj">mmproj 哈希</button>`);
        if (x.configured && ['media', 'search', 'vision', 'asr', 'translate', 'coder', 'music'].includes(x.id)) actions.push(`<button class="role-action" data-role-test="${esc(x.id)}">加载自检</button>`);
        el.innerHTML = `<div class="role-top"><span class="role-name">${esc(x.label)}</span><span class="role-badge ${cls}">${esc(label)}</span></div>
          <div class="role-model" title="${esc(x.model || x.apiUrl || '')}">${esc(model)}</div>
          <div class="role-meta">${esc(meta.join(' · ') || x.desc)}</div>
          ${x.warnings && x.warnings.length ? `<div class="role-warn">${esc(x.warnings.join('；'))}</div>` : ''}
          <div class="role-actions">${actions.join('')}<span class="role-hash-out" id="roleHash-${esc(x.id)}"></span></div>`;
        box.appendChild(el);
      }
      if (hint) {
        const c = r.counts || {};
        const parts = [];
        if (c.running) parts.push(c.running + ' 运行中');
        if (c.ready) parts.push(c.ready + ' 文件就绪');
        if (c.warning) parts.push(c.warning + ' 待补投影');
        if (c.missing) parts.push(c.missing + ' 文件缺失');
        if (c.unconfigured) parts.push(c.unconfigured + ' 未配置');
        if (c.api) parts.push(c.api + ' 接口就绪');
        if (c.system) parts.push(c.system + ' 系统内置');
        hint.textContent = parts.join(' · ') + ' · ' + new Date(r.checkedAt).toLocaleTimeString();
      }
    }

    async function refreshRoleMatrix(showToast) {
      const box = $('#roleMatrix');
      if (!box) return;
      if (showToast) toast('正在检查角色文件…');
      try {
        const r = await api.invoke('roles:list');
        if (showToast) toast('角色文件状态已刷新');
        roleMatrix = r;
        renderRoleMatrix(r);
      } catch (e) {
        if (box) box.innerHTML = '<div class="run-empty">检查失败：' + esc((e && e.message) || e) + '</div>';
        if (showToast) toast('检查失败：' + ((e && e.message) || e), true);
      }
    }

    async function hashRoleFile(role, which) {
      const out = document.getElementById('roleHash-' + role);
      if (out) out.textContent = '计算中…';
      try {
        const r = await api.invoke('roles:hash', role, which);
        if (!r || !r.ok) throw new Error((r && r.error) || '哈希计算失败');
        if (out) {
          out.textContent = r.sha256.slice(0, 16) + '…';
          out.title = r.sha256 + ' · ' + r.bytes + ' B · ' + r.ms + ' ms';
        }
        toast(which === 'mmproj' ? 'mmproj SHA256 已计算' : '模型 SHA256 已计算');
      } catch (e) {
        if (out) out.textContent = '失败';
        toast('哈希失败：' + ((e && e.message) || e), true);
      }
    }

    async function testRole(role) {
      const out = document.getElementById('roleHash-' + role);
      if (out) out.textContent = '加载中…';
      toast('正在真实加载该角色模型…');
      try {
        const r = await api.invoke('aux:test', [role]);
        const one = (r && r.results && r.results[0]) || {};
        let msg;
        if (one.ok) {
          msg = '加载成功' + (one.port ? ' · 端口 ' + one.port : '') + (one.ms ? ' · ' + one.ms + 'ms' : '');
          toast((one.label || role) + ' 加载成功' + (one.ms ? ' · ' + one.ms + 'ms' : ''));
        } else {
          msg = '失败：' + (one.error || '未知错误');
          toast((one.label || role) + ' 加载失败：' + (one.error || '未知错误'), true);
        }
        await refreshRoleMatrix(false);
        const out2 = document.getElementById('roleHash-' + role);
        if (out2) out2.textContent = msg;
      } catch (e) {
        if (out) out.textContent = '失败';
        toast('加载失败：' + ((e && e.message) || e), true);
      }
    }

    async function refreshAdvice() {
      const out = $('#advisorOut');
      const plan = $('#modelPlan');
      if (!out && !plan) return;
      if (out) out.textContent = '正在按硬件评估推荐组合…';
      if (plan) plan.innerHTML = '<div class="run-empty">正在评估项目功能与模型…</div>';
      const profile = $('#setModelProfile').value || (state.settings && state.settings.modelProfile) || 'auto';
      let r;
      try {
        r = await api.invoke('models:advice', { profile });
      } catch (e) {
        if (out) out.textContent = '评估失败：' + ((e && e.message) || e);
        if (plan) plan.innerHTML = '<div class="run-empty">评估失败：' + esc((e && e.message) || e) + '</div>';
        return;
      }
      if (!r || !r.ok) {
        if (out) out.textContent = (r && r.error) || '评估失败';
        if (plan) plan.innerHTML = '<div class="run-empty">评估失败：' + esc((r && r.error) || '未知错误') + '</div>';
        return;
      }
      advice = r;
      renderLatestPlan(r.latest);
      renderModelPlan(r);
      const hw = r.hardware || {};
      const gpu = r.gpu ? `${r.gpu.name} · ${r.gpu.vramGB}GB 显存` : '未检测到 NVIDIA 显存（按 CPU 档）';
      const mark = { installed: '● 已安装', missing: '○ 未安装', nearby: '◐ 同族可用', reuse: '↺ 复用主模型', external: '↗ 外部/需 GPU' };
      const lines = [];
      lines.push(`硬件：${hw.cpu || '未知'} · ${hw.memGB || '?'}GB 内存 · ${gpu}`);
      const backend = hw.gpu && hw.gpu.available ? 'GPU 后端可用' : '运行时无 GPU 后端（CPU 模式）';
      lines.push(`推理后端：${backend}${hw.gpu && hw.gpu.devices && hw.gpu.devices.length ? ' · ' + hw.gpu.devices.join(', ') : ''}`);
      lines.push(`档位：${r.profileLabel} — ${r.summary}`);
      if (r.latest && r.latest.ok) lines.push(`最新搭配：${r.latest.tier} · 可用预算约 ${r.latest.budgetGB}GB（按显存 90% + 可卸载内存 45% 估算，不做性能上限）`);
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
      if (!advice || !advice.ok) { toast('先点「重新评估」'); return; }
      const patch = Object.assign(collectSettings(), advice.patch || {});
      if (!patch.chatModel) { toast('没有可填入的主模型，先下载/扫描模型'); return; }
      state.settings = await api.invoke('settings:save', patch);
      if (onSettingsApplied) await onSettingsApplied();
      toast('已填入本机同名的推荐文件；推荐组合本身不变');
    }

    function applySpecialAdvice() {
      if (!advice || !advice.ok || !advice.special) { toast('先点「重新评估」'); return; }
      const map = {
        coder: ['#setCoderEngine', 'coderEngine'],
        vision: ['#setVisionEngine', 'visionEngine'],
        asr: ['#setAsrEngine', 'asrEngine'],
        translate: ['#setTranslateEngine', 'translateEngine'],
        music: ['#setMusicEngine', 'musicEngine'],
        musicgen: ['#setMusicGenModel', null],
        tts: ['#setTtsEngine', 'ttsEngine'],
        imagegen: ['#setImageEngine', 'imageEngine'],
      };
      for (const x of advice.special) {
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

    function bind() {
      if (bound) return;
      bound = true;
      const refresh = $('#btnRoleRefresh');
      if (refresh) refresh.addEventListener('click', () => refreshRoleMatrix(true));
      const matrix = $('#roleMatrix');
      if (matrix) matrix.addEventListener('click', e => {
        const btn = e.target && e.target.closest && e.target.closest('button');
        if (!btn) return;
        if (btn.dataset.roleHash) hashRoleFile(btn.dataset.roleHash, btn.dataset.hashWhich || 'model');
        else if (btn.dataset.roleTest) testRole(btn.dataset.roleTest);
      });
      const evalBtn = $('#btnModelAdvice');
      if (evalBtn) evalBtn.addEventListener('click', refreshAdvice);
      const applyBtn = $('#btnApplyAdvice');
      if (applyBtn) applyBtn.addEventListener('click', applyAdvice);
      const specialBtn = $('#btnSpecialAdvice');
      if (specialBtn) specialBtn.addEventListener('click', applySpecialAdvice);
      const profile = $('#setModelProfile');
      if (profile) profile.addEventListener('change', refreshAdvice);
    }

    return { bind, refreshRoleMatrix, refreshAdvice, applyAdvice, applySpecialAdvice };
  }

  window.createModelRolesPanel = createModelRolesPanel;
})();
