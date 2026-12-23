'use strict';

// 模型库领域：只负责目录浏览、分页、下载进度和“选用”动作。
// 具体把某个模型填到哪个设置槽位，由 app.js 通过回调决定，模块不反向依赖设置页结构。
(function () {
  const ROLE_NAMES = {
    main: '主模型', embed: '嵌入', rerank: '重排', asr: '语音转写', tts: '语音合成',
    musicgen: '音乐生成', vision: '视觉', code: '代码', image: '图片', video: '视频',
    translate: '翻译', music: '音乐理解',
  };

  function createModelLibraryPanel({ api, $, esc, toast, sizeText, onUsePack, onUseNearby, onDownloaded }) {
    const state = {
      catalog: [],
      page: 1,
      pageSize: 12,
      downloads: {},
    };
    let bound = false;

    function catalogMatches(pack, query) {
      if (!query) return true;
      const hay = [pack.title, pack.id, pack.role, pack.tier, pack.why, pack.source]
        .concat((pack.files || []).map(f => f.name))
        .concat((pack.nearby || []).map(f => f.name))
        .filter(Boolean).join(' ').toLowerCase();
      return query.toLowerCase().split(/\s+/).filter(Boolean).every(word => hay.includes(word));
    }

    function bytesOf(x) {
      return Math.round((x && (x.size || (x.sizeGB || x.totalGB || 0) * 1000 ** 3)) || 0);
    }

    function render() {
      const lib = $('#modelLibrary');
      if (!lib) return;
      const q = (($('#modelLibSearch') || {}).value || '').trim();
      const raw = state.catalog || [];
      const filtered = raw.filter(pack => catalogMatches(pack, q));
      const rawSize = Number(state.pageSize);
      const pageSize = Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : 12;
      const totalPages = pageSize > 0 ? Math.max(1, Math.ceil(filtered.length / pageSize)) : 1;
      if (state.page > totalPages) state.page = totalPages;
      if (state.page < 1) state.page = 1;
      const start = pageSize > 0 ? (state.page - 1) * pageSize : 0;
      const shown = pageSize > 0 ? filtered.slice(start, start + pageSize) : filtered;
      const count = $('#modelLibCount');
      if (count) count.textContent = q ? '筛选 ' + filtered.length + ' / ' + raw.length + ' 个包' : raw.length + ' 个包';
      const page = $('#modelLibPage');
      if (page) page.textContent = (pageSize > 0 ? state.page : 1) + ' / ' + totalPages;
      const prev = $('#modelLibPrev');
      const next = $('#modelLibNext');
      if (prev) prev.disabled = pageSize === 0 || state.page <= 1;
      if (next) next.disabled = pageSize === 0 || state.page >= totalPages;
      lib.innerHTML = '';
      if (!shown.length) {
        lib.innerHTML = '<div class="run-empty">' + (q ? '没有匹配的模型包，换个关键词试试。' : '模型目录为空。') + '</div>';
        return;
      }
      for (const pack of shown) {
        const files = pack.files || [];
        const have = files.filter(f => f.installed).length;
        const allHave = files.length > 0 && have === files.length;
        const prog = state.downloads[pack.id];
        const near = pack.nearby || [];
        const card = document.createElement('div');
        const packBytes = files.reduce((n, f) => n + bytesOf(f), 0) || bytesOf(pack);
        card.className = 'model-card';
        card.innerHTML = `<div class="mc-head"><div><div class="mc-title">${esc(pack.title || pack.id)}</div><div class="mc-meta">${esc(ROLE_NAMES[pack.role] || pack.role)} · ${esc(pack.tier || '')} · ${sizeText(packBytes)}</div></div><span class="mc-badge ${allHave ? 'on' : ''}">${allHave ? '已安装' : have ? have + '/' + files.length + ' 个文件' : near.length ? '本机有同族' : '未安装'}</span></div>
          <div class="mc-files">${files.map(f => `<div class="mc-file ${f.installed ? 'on' : ''}"><span>${esc(f.displayName || f.name)}</span><span>${sizeText(bytesOf(f))}${f.installed ? ' · 已就位' : ''}${f.sha256 ? ' · SHA256' : ''}</span></div>`).join('')}</div>
          ${near.length ? `<div class="mc-file on"><span>本机同族：${esc(near[0].name)}</span><span>${near[0].sizeGB}GB</span></div>` : ''}
          ${pack.why ? `<div class="mc-why">${esc(pack.why)}</div>` : ''}
          <div class="model-progress ${prog ? '' : 'hidden'}"><div class="mp-bar"><div class="mp-fill" style="width:${prog ? Math.max(1, Math.round(prog.percent || 0)) : 0}%"></div></div><div class="mp-text">${prog ? esc(prog.file || '准备中') + ' · ' + Math.round(prog.percent || 0) + '% · ' + sizeText(prog.bytes || 0) + ' / ' + sizeText(prog.total || 0) : ''}</div></div>
          <div class="mc-foot">
            ${allHave ? '<button class="small-btn" data-use="' + esc(pack.id) + '">填入设置</button>' : '<button class="small-btn" data-download="' + esc(pack.id) + '" ' + (prog || !files.length ? 'disabled' : '') + '>下载</button>'}
            ${!allHave && near.length ? '<button class="small-btn" data-use-nearby="' + esc(pack.id) + '">用本机同族</button>' : ''}
            ${files[0] && files[0].url ? '<a class="mc-src" href="' + esc(files[0].url) + '" target="_blank" rel="noreferrer">源文件</a>' : ''}
            ${prog ? '<button class="small-btn" data-cancel="' + esc(pack.id) + '">取消</button>' : ''}
            ${prog && prog.error ? '<span class="mc-error">' + esc(prog.error) + '</span>' : ''}
          </div>`;
        lib.appendChild(card);
      }
    }

    async function refresh(force) {
      const lib = $('#modelLibrary');
      if (!lib) return;
      const r = await api.invoke('models:catalog', force ? { force: true } : {});
      if (!r || !r.ok) {
        lib.innerHTML = '<div class="run-empty">模型库读取失败：' + esc((r && r.error) || '未知错误') + '</div>';
        return;
      }
      state.catalog = r.packs || [];
      const dir = $('#modelLibDir');
      if (dir) dir.textContent = r.dir || '未设置模型目录';
      const hint = $('#modelLibHint');
      if (hint) {
        const c = r.catalog || {};
        const labels = { builtin: '内置快照', cache: '本地缓存', remote: '远程目录', 'stale-cache': '过期缓存回退', 'builtin-fallback': '远程失败，内置回退' };
        const when = c.fetchedAt ? ' · ' + new Date(c.fetchedAt).toLocaleTimeString() : '';
        const digest = c.digest ? ' · ' + c.digest : '';
        hint.textContent = '来源：' + (labels[c.source] || c.source || '内置') + when + digest
          + (c.error ? ' · ' + c.error : '')
          + '。下载不设大小上限，完成后逐字节校验 SHA256。';
      }
      render();
    }

    async function downloadPack(id) {
      if (state.downloads[id]) return;
      state.downloads[id] = { percent: 0, file: '', bytes: 0, total: 0 };
      await refresh();
      let r;
      try {
        r = await api.invoke('models:download', { id });
      } catch (e) {
        delete state.downloads[id];
        await refresh();
        toast('下载失败：' + ((e && e.message) || e), true);
        return;
      }
      delete state.downloads[id];
      await refresh();
      if (r && r.ok) {
        const files = Array.isArray(r.files) ? r.files : [];
        const checked = files.length > 0 && files.every(f => f.sha256 && (f.verified || f.skipped));
        toast(checked ? '模型下载完成，文件大小与 SHA256 已校验' : '模型下载完成，已刷新可选列表');
        if (onDownloaded) await onDownloaded(r);
      } else {
        toast((r && r.error) || '下载失败', true);
      }
    }

    function bind() {
      if (bound) return;
      const lib = $('#modelLibrary');
      if (!lib) return;
      bound = true;
      const search = $('#modelLibSearch');
      if (search) search.addEventListener('input', () => { state.page = 1; render(); });
      const size = $('#modelLibPageSize');
      if (size) size.addEventListener('change', () => { state.pageSize = Number(size.value); state.page = 1; render(); });
      const prev = $('#modelLibPrev');
      if (prev) prev.addEventListener('click', () => { if (state.page > 1) { state.page--; render(); } });
      const next = $('#modelLibNext');
      if (next) next.addEventListener('click', () => { state.page++; render(); });
      lib.addEventListener('click', async e => {
        const use = e.target.closest('[data-use]');
        if (use) {
          const pack = (state.catalog || []).find(p => p.id === use.dataset.use);
          if (!pack) return;
          const files = (pack.files || []).filter(f => f.installed);
          if (!files.length) return;
          if (onUsePack) {
            try { await onUsePack(pack, files); } catch (err) { toast('填入设置失败：' + ((err && err.message) || err), true); }
          }
          return;
        }
        const dl = e.target.closest('[data-download]');
        if (dl) { downloadPack(dl.dataset.download); return; }
        const nb = e.target.closest('[data-use-nearby]');
        if (nb) {
          const pack = (state.catalog || []).find(p => p.id === nb.dataset.useNearby);
          if (!pack || !pack.nearby || !pack.nearby.length) return;
          if (onUseNearby) {
            try { await onUseNearby(pack, pack.nearby[0]); } catch (err) { toast('填入同族模型失败：' + ((err && err.message) || err), true); }
          }
          return;
        }
        const cancel = e.target.closest('[data-cancel]');
        if (cancel) {
          await api.invoke('models:downloadCancel', cancel.dataset.cancel);
          toast('已请求取消下载');
        }
      });
      api.on('models:download', d => {
        if (d.status === 'done' || d.status === 'error') {
          delete state.downloads[d.id];
          refresh();
          return;
        }
        state.downloads[d.id] = { percent: d.percent || 0, file: d.file || '', bytes: d.received || 0, total: d.total || 0, error: d.error || '' };
        const card = lib.querySelector('[data-download="' + d.id + '"], [data-cancel="' + d.id + '"]');
        const holder = card ? card.closest('.model-card') : null;
        if (holder) {
          const boxEl = holder.querySelector('.model-progress');
          if (boxEl) boxEl.classList.remove('hidden');
          const fill = holder.querySelector('.mp-fill');
          if (fill) fill.style.width = Math.max(1, Math.round(state.downloads[d.id].percent)) + '%';
          const text = holder.querySelector('.mp-text');
          if (text) text.textContent = (d.file || '准备中') + ' · ' + Math.round(state.downloads[d.id].percent) + '% · ' + sizeText(d.received || 0) + ' / ' + sizeText(d.total || 0);
        } else {
          refresh();
        }
      });
    }

    return { bind, refresh };
  }

  window.createModelLibraryPanel = createModelLibraryPanel;
})();
