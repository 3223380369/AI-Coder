'use strict';

// 设置面板在 app.js 之前同步挂载：app.js 顶层就会绑定这些控件，
// 不能等到 DOMContentLoaded 再异步插入。这里只做一次固定片段的同步读取。
(() => {
  const host = document.getElementById('settingsMain');
  if (!host) return;
  try {
    const r = window.api && window.api.panelsSync ? window.api.panelsSync() : null;
    if (!r || !r.ok) throw new Error((r && r.error) || '界面接口不可用');
    host.innerHTML = [r.panels.model, r.panels.runtime, r.panels.data].join('\n');
    window.__settingsPanelsMounted = true;
  } catch (err) {
    host.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'setting-card';
    const title = document.createElement('div');
    title.className = 'card-head';
    const h = document.createElement('h3');
    h.textContent = '设置面板加载失败';
    title.appendChild(h);
    const text = document.createElement('div');
    text.className = 'muted';
    text.textContent = err && err.message ? err.message : String(err);
    card.append(title, text);
    host.appendChild(card);
    window.__settingsPanelsMounted = false;
  }
})();
