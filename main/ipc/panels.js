'use strict';

// 界面壳层 IPC：把静态设置面板片段交给渲染层挂载。
// 只读固定文件，不接受路径参数，避免把任意文件读取能力暴露给页面。

const fs = require('fs');
const path = require('path');

const PANEL_FILES = {
  model: 'settings-model.html',
  runtime: 'settings-runtime.html',
  data: 'settings-data.html',
};

module.exports = function registerPanelsIpc({ ipcMain, root }) {
  const dir = path.join(root, 'renderer', 'panels');
  const panels = {};
  let error = null;

  try {
    for (const [key, file] of Object.entries(PANEL_FILES)) {
      const markup = fs.readFileSync(path.join(dir, file), 'utf8');
      if (!markup.trim()) throw new Error(file + ' 为空');
      panels[key] = markup;
    }
  } catch (err) {
    error = err.message;
  }

  const payload = error ? { ok: false, error } : { ok: true, panels };
  ipcMain.handle('ui:panels', () => payload);
  ipcMain.on('ui:panelsSync', e => { e.returnValue = payload; });
};
