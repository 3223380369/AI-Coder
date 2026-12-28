'use strict';

// 工作区面板：文件树、编辑器打开/保存、运行脚本、文件级 AI 提问。
// 只暴露 bind / loadTree / openFile，文件系统和 Monaco 细节留在模块内部。
(function () {
  function createWorkspacePanel(deps) {
    const state = deps.state;
    const api = deps.api;
    const $ = deps.$;
    const $$ = deps.$$;
    const esc = deps.esc;
    const toast = deps.toast;
    const askText = deps.askText;
    const confirmBox = deps.confirmBox;
    const sizeText = deps.sizeText;
    const getEditorText = deps.getEditorText;
    const setEditorText = deps.setEditorText;
    const focusEditor = deps.focusEditor;
    const onAsk = deps.onAsk;
    const getSettings = deps.getSettings || (() => ({}));
    let bound = false;

    async function loadTree() {
      const r = await api.invoke('workspace:tree', '.');
      if (!r || !r.ok) { toast((r && r.error) || '读取工作区失败', true); return; }
      state.treeRoot = r.root;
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
        const size = it.dir ? '' : '<span class="sz">' + sizeText(it.size) + '</span>';
        el.innerHTML = arrow + '<span class="nm">' + esc(it.name) + '</span>' + size;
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
      closePreview();
      state.editorFile = rel;
      $('#editorName').textContent = rel;
      $('#tabPath').textContent = rel;
      setEditorText(r.text, rel);
      $$('.tree-item').forEach(x => x.classList.remove('sel'));
      if (el) el.classList.add('sel');
      setTimeout(focusEditor, 30);
    }

    async function newFile() {
      const p = await askText('新建文件', '相对工作区的路径，例如 src/main.js', '');
      if (!p) return;
      const r = await api.invoke('workspace:write', { rel: p, text: '' });
      if (r && r.ok) { await loadTree(); await openFile(p); } else toast((r && r.error) || '创建失败', true);
    }

    async function saveFile() {
      if (!state.editorFile) { toast('先打开或新建一个文件'); return; }
      const r = await api.invoke('workspace:write', { rel: state.editorFile, text: getEditorText() });
      if (r && r.ok) toast('已保存'); else toast((r && r.error) || '保存失败', true);
    }

    async function runJs() {
      const code = getEditorText();
      // 空跑要说清原因：是没打开文件，还是文件里没内容。原来两种都只说“编辑器是空的”，
      // 用户分不清该去哪一步，且提示是普通样式，很容易被忽略。
      if (!state.editorFile) { toast('还没打开文件：先在左侧文件树里点一个文件，再点运行', true); return; }
      if (!String(code || '').trim()) { toast('文件「' + state.editorFile + '」是空的，先写点内容再运行', true); return; }
      $('#console').textContent = '运行中…（' + state.editorFile + '）';
      const r = await api.invoke('run:js', { code, cwd: state.treeRoot || getSettings().workspace });
      const out = String((r && r.output) || '').trim();
      const code0 = r && r.code !== undefined ? r.code : -1;
      $('#console').textContent = (Number(code0) === 0 ? '退出码 0（成功）' : '退出码 ' + code0 + '（失败）')
        + '\n' + (out || '（这次运行没有任何输出）');
    }

    async function runCommand() {
      const cmd = await askText('运行命令', '在当前工作区执行（Windows cmd）', '');
      if (!cmd) return;
      $('#console').textContent = '运行中…\n> ' + cmd;
      const r = await api.invoke('run:command', { cmd, cwd: state.treeRoot || getSettings().workspace });
      const out = String((r && r.output) || '').trim();
      const code0 = r && r.code !== undefined ? r.code : -1;
      // 正常结束时不再留任何空的“错误”段落，避免让人以为出错了。
      $('#console').textContent += '\n\n' + (Number(code0) === 0 ? '退出码 0（成功）' : '退出码 ' + code0 + '（失败）')
        + '\n' + (out || '（这条命令没有任何输出）');
    }

    async function askAiAboutFile(kind) {
      if (!state.editorFile) { toast('先打开一个文件', true); return; }
      const code = getEditorText();
      if (!code.trim()) { toast('文件是空的', true); return; }
      const action = {
        explain: '解释这个文件的整体逻辑、关键函数和潜在坑',
        fix: '检查这个文件的 bug、边界问题和逻辑漏洞，给出可直接落地的修改',
        note: '给这个文件补充清晰的中文注释，不要改变原有行为',
      }[kind];
      if (!action) return;
      onAsk('请' + action + '。文件：' + state.editorFile + '\n\n```\n' + code.slice(0, 22000) + '\n```');
    }

    async function removeFile() {
      if (!state.editorFile) { toast('先打开一个文件', true); return; }
      if (!(await confirmBox('删除文件「' + state.editorFile + '」？此操作不可撤销。'))) return;
      const r = await api.invoke('workspace:delete', state.editorFile);
      if (!r || !r.ok) { toast((r && r.error) || '删除失败', true); return; }
      state.editorFile = '';
      $('#editorName').textContent = '未打开文件';
      $('#tabPath').textContent = '';
      setEditorText('', '');
      await loadTree();
      toast('已删除');
    }

    async function previewHtml() {
      const text = getEditorText();
      if (!String(text || '').trim()) { toast('编辑器是空的，先打开或写入一个网页文件', true); return; }
      const looksHtml = /\.html?$/i.test(state.editorFile || '') || /^\s*(<!doctype|<html|<head|<body|<div|<script|<style|<svg|<section)/i.test(text);
      if (!looksHtml) { toast('当前内容看起来不是网页，先打开一个 .html 文件', true); return; }
      const frame = $('#htmlPreviewFrame');
      // 先把预览层显示出来再灌内容：容器还是 display:none 时 iframe 没有尺寸，
      // 内容会加载却不绘制，表现为一片空白。
      $('#htmlPreview').classList.remove('hidden');
      // 同目录的图片、样式、字体、脚本由主进程读成内联数据再注入；
      // 沙箱没有同源权限，外链相对路径在这里是加载不出来的。
      let out = String(text);
      try {
        const r = await api.invoke('workspace:inlineHtml', { file: state.editorFile || '', html: out });
        if (r && r.ok && r.html) out = r.html;
      } catch (_) {}
      // 只塞文本，不进主文档：sandbox 没给同源权限，脚本无法读本机文件、也碰不到应用界面。
      requestAnimationFrame(() => {
        frame.srcdoc = out;
        void frame.offsetHeight;
      });
    }

    function closePreview() {
      const box = $('#htmlPreview');
      const frame = $('#htmlPreviewFrame');
      if (frame) frame.srcdoc = '';
      if (box) box.classList.add('hidden');
    }

    function bind() {
      if (bound) return;
      bound = true;
      $('#btnRefreshTree').addEventListener('click', loadTree);
      $('#btnOpenWorkspace').addEventListener('click', async () => {
        const r = await api.invoke('workspace:set');
        if (r && r.ok) { getSettings().workspace = r.root; loadTree(); toast('工作区已切换'); }
      });
      $('#btnNewFile').addEventListener('click', newFile);
      $('#btnSaveFile').addEventListener('click', saveFile);
      $('#btnPreviewHtml') && $('#btnPreviewHtml').addEventListener('click', previewHtml);
      $('#btnClosePreview') && $('#btnClosePreview').addEventListener('click', closePreview);
      $('#btnRunJs').addEventListener('click', runJs);
      $('#btnRunCmd').addEventListener('click', runCommand);
      $('#btnClearOut').addEventListener('click', () => { $('#console').textContent = ''; });
      $('#btnAskExplain').addEventListener('click', () => askAiAboutFile('explain'));
      $('#btnAskFix').addEventListener('click', () => askAiAboutFile('fix'));
      $('#btnAskNote').addEventListener('click', () => askAiAboutFile('note'));
      $('#btnDeleteFile').addEventListener('click', removeFile);
    }

    return { bind, loadTree, openFile };
  }

  window.createWorkspacePanel = createWorkspacePanel;
})();
