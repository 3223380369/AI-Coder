'use strict';

// 浏览器页：只暴露 bind / ensure / create，标签页状态和 webview 生命周期留在模块内部。
// 不在加载时触碰 DOM，避免脚本顺序和全局初始化顺序互相绑死。
(function () {
  function createBrowserPanel(deps) {
    const api = deps.api;
    const $ = deps.$;
    const getSettings = deps.getSettings || (() => ({}));
    const tabs = [];
    let activeId = null;
    let seq = 0;
    let bound = false;

    function homeUrl() {
      return 'file://' + location.pathname.replace(/[^/\\]+$/, 'browser-home.html');
    }

    // 广告拦截状态必须是现查现显示：文案以前写死成「已开启」，
    // 用户关掉开关后仍然说开启，规则数和拦截数也不出现，等于骗人。
    function statusText(st) {
      if (!st) return '就绪 · 广告拦截状态读取失败';
      if (st.error) return '就绪 · 广告拦截状态读取失败：' + String(st.error).slice(0, 40);
      if (!st.enabled) return '就绪 · 广告拦截已关闭';
      return '就绪 · 广告拦截已开启（' + (Number(st.rules) || 0) + ' 条规则 · 已拦 ' + (Number(st.blocked) || 0) + ' 次）';
    }

    function refreshStatus() {
      const el = $('#browserStatus');
      if (!el) return;
      if (!activeId) { el.textContent = '没有打开的标签页'; return; }
      el.textContent = '就绪 · 正在读取广告拦截状态';
      Promise.resolve()
        .then(() => api.invoke('browser:stats'))
        .then(st => { if (activeId && el.isConnected) el.textContent = statusText(st); })
        .catch(e => { if (el.isConnected) el.textContent = '就绪 · 广告拦截状态读取失败：' + ((e && e.message) || e); });
    }

    function normalize(q) {
      const text = String(q || '').trim();
      if (!text) return '';
      if (/^https?:\/\//i.test(text)) return text;
      if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(text)) return 'https://' + text;
      const encoded = encodeURIComponent(text);
      const engine = (getSettings() || {}).searchEngine || 'bing';
      if (engine === 'so') return 'https://www.so.com/s?q=' + encoded;
      if (engine === 'ddg') return 'https://duckduckgo.com/?q=' + encoded;
      return 'https://www.bing.com/search?q=' + encoded;
    }

    function bindActions(tabState) {
      const wv = tabState.wv;
      $('#bBack').onclick = () => { try { wv.goBack(); } catch (_) {} };
      $('#bForward').onclick = () => { try { wv.goForward(); } catch (_) {} };
      $('#bReload').onclick = () => { try { wv.reload(); } catch (_) {} };
      $('#bExternal').onclick = () => { if (tabState.url) api.invoke('app:openExternal', tabState.url); };
    }

    function setActive(id) {
      activeId = id;
      for (const t of tabs) {
        t.wv.classList.toggle('active', t.id === id);
        t.tab.classList.toggle('active', t.id === id);
      }
      if (!id) {
        $('#bUrl').value = '';
        $('#browserStatus').textContent = '没有打开的标签页';
        return;
      }
      const t = tabs.find(x => x.id === id);
      if (!t) return;
      $('#bUrl').value = t.url || '';
      refreshStatus();
      bindActions(t);
    }

    function create(url) {
      const id = 't' + (++seq) + '-' + Date.now();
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
      tab.innerHTML = '<span class="tt">新标签页</span><span class="x">✕</span>';
      tab.addEventListener('click', e => {
        if (e.target.classList.contains('x')) { close(id); return; }
        setActive(id);
      });
      $('#browserTabs').appendChild(tab);

      const st = { id, wv, tab, title: '新标签页', url: url };
      tabs.push(st);
      setActive(id);

      wv.addEventListener('did-navigate', e => {
        st.url = e.url;
        if (id === activeId) $('#bUrl').value = e.url;
        wv.executeJavaScript('document.title')
          .then(title => { st.title = title || '新标签页'; tab.querySelector('.tt').textContent = st.title.slice(0, 18); })
          .catch(() => {});
      });
      wv.addEventListener('did-navigate-in-page', e => { if (id === activeId) $('#bUrl').value = e.url; });
      wv.addEventListener('page-title-updated', e => { st.title = e.title; tab.querySelector('.tt').textContent = e.title.slice(0, 18); });
      wv.addEventListener('did-fail-load', e => { if (id === activeId) $('#browserStatus').textContent = '加载失败：' + e.errorDescription; });
      wv.addEventListener('new-window', e => { create(e.url); });
      return st;
    }

    function close(id) {
      const i = tabs.findIndex(x => x.id === id);
      if (i < 0) return;
      const t = tabs[i];
      t.wv.remove();
      t.tab.remove();
      tabs.splice(i, 1);
      if (activeId === id) setActive(tabs[0] ? tabs[0].id : null);
    }

    function go() {
      const url = normalize($('#bUrl').value);
      if (!url) return;
      if (!activeId) { create(url); return; }
      const t = tabs.find(x => x.id === activeId);
      if (!t) { create(url); return; }
      t.url = url;
      t.wv.loadURL(url);
    }

    function ensure() {
      if (!tabs.length) create(homeUrl());
      else refreshStatus();
    }

    function bind() {
      if (bound) return;
      bound = true;
      $('#bGo').addEventListener('click', go);
      $('#bUrl').addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
      $('#bNewTab').addEventListener('click', () => create(homeUrl()));
    }

    return { bind, ensure, create };
  }

  window.createBrowserPanel = createBrowserPanel;
})();
