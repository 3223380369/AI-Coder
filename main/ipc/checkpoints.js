'use strict';

// 检查点 IPC：列出某个工作区的快照、按快照回滚。
const checkpoints = require('../../core/checkpoints');
const store = require('../../core/store');

module.exports = function registerCheckpointsIpc({ ipcMain }) {
  ipcMain.handle('checkpoints:list', (e, workspace) => {
    const ws = String(workspace || store.workspace() || '');
    return { ok: true, workspace: ws, items: checkpoints.list(ws, 100) };
  });
  ipcMain.handle('checkpoints:restore', (e, payload) => {
    const p = payload || {};
    const ws = String(p.workspace || store.workspace() || '');
    const id = String(p.id || '');
    if (!id) return { ok: false, error: '缺少检查点编号' };
    try {
      const r = checkpoints.restore(ws, id);
      return Object.assign({ workspace: ws, id }, r);
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
};
