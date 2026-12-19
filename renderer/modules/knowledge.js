'use strict';

// 知识库面板：资料列表、增删、检索都收在这里。
// 外部只依赖 bind / refresh 两个动作，不再把 DOM id 和按钮事件散落到主脚本。
(function () {
  function createKnowledgePanel(deps) {
    const api = deps.api;
    const $ = deps.$;
    const esc = deps.esc;
    const toast = deps.toast;
    const confirmBox = deps.confirmBox;
    const askText = deps.askText;
    let bound = false;

    function sourceName(p) {
      return String(p || '').replace(/\\/g, '/').split('/').pop();
    }

    async function refresh() {
      const r = await api.invoke('kb:list');
      const docs = (r && r.docs) || [];
      $('#kbStats').textContent = docs.length + ' 份资料 · ' + ((r && r.stats && r.stats.chars) || 0) + ' 字';
      const list = $('#kbList');
      list.innerHTML = '';
      if (!docs.length) {
        list.innerHTML = '<div class="muted" style="padding:8px">知识库还是空的：可以多选本地文件，或粘贴一段文本。</div>';
        return;
      }
      for (const d of docs) {
        const el = document.createElement('div');
        el.className = 'kb-item';
        const src = d.source ? '<span class="src" title="' + esc(d.source) + '">' + esc(sourceName(d.source)) + '</span>' : '';
        el.innerHTML = '<span class="t" title="' + esc(d.title) + '">' + esc(d.title) + '</span>' + src +
          '<span class="m">' + (d.chunks || 0) + ' 段 · ' + (d.chars || 0) + ' 字</span>' +
          '<button class="h-view">查看</button><button class="h-del">删</button>';
        el.querySelector('.h-view').addEventListener('click', async () => {
          const rd = await api.invoke('kb:read', d.id);
          $('#kbResult').textContent = rd && rd.text
            ? ('【' + d.title + '】\n\n' + rd.text.slice(0, 20000) + (rd.text.length > 20000 ? '\n\n…（仅预览前 20000 字）' : ''))
            : '读不到这份资料的原文（文件可能已被手动删除）。';
        });
        el.querySelector('.h-del').addEventListener('click', async () => {
          if (!(await confirmBox('从知识库删除「' + d.title + '」？原文件不会动。'))) return;
          await api.invoke('kb:remove', d.id);
          refresh();
          toast('已从知识库移除');
        });
        list.appendChild(el);
      }
    }

    function bind() {
      if (bound) return;
      bound = true;
      $('#btnAddKbFile').addEventListener('click', async () => {
        const r = await api.invoke('kb:addFile');
        if (r && r.ok) {
          const failed = (r.failed || []).length ? '，失败 ' + r.failed.length + ' 个' : '';
          refresh();
          toast('已加入 ' + r.added + ' 份资料' + failed);
        } else if (r && r.error) toast(r.error, true);
      });
      $('#btnOpenKbDir').addEventListener('click', async () => {
        const r = await api.invoke('kb:openDir');
        if (r && r.ok) toast('已打开资料目录');
        else toast((r && r.error) || '打开失败', true);
      });
      $('#btnRefreshKb').addEventListener('click', () => { refresh(); toast('已刷新'); });
      $('#btnClearKb').addEventListener('click', async () => {
        if (!(await confirmBox('清空知识库？索引、向量和知识库里的资料副本都会被删除；你选过的原始文件不会动。'))) return;
        const r = await api.invoke('kb:clear');
        refresh();
        $('#kbResult').textContent = '';
        toast('已清空 ' + ((r && r.removed) || 0) + ' 份资料');
      });
      $('#btnAddKbText').addEventListener('click', async () => {
        const title = await askText('粘贴文本', '资料标题', '未命名资料');
        if (!title) return;
        const text = await askText('粘贴文本', '把内容粘贴到下面（单行也可以，回车提交）', '');
        if (!text) return;
        const r = await api.invoke('kb:addText', { title, text });
        if (r && r.ok) { refresh(); toast('已加入知识库'); } else toast((r && r.error) || '失败', true);
      });
      $('#btnKbSearch').addEventListener('click', async () => {
        const q = $('#kbQuery').value.trim();
        if (!q) return;
        const hits = await api.invoke('kb:search', q);
        $('#kbResult').textContent = (hits || []).map(h => '[' + h.doc.title + '] ' + h.text.slice(0, 300)).join('\n\n---\n\n') || '没有命中';
      });
    }

    return { bind, refresh };
  }

  window.createKnowledgePanel = createKnowledgePanel;
})();
