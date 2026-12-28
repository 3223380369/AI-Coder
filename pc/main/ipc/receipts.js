'use strict';

// 工具收据 IPC：按请求 runId 查一个请求里每个工具的耗时/成败，或列最近的请求。
const receipts = require('../../core/tool-receipts');

module.exports = function registerReceiptsIpc({ ipcMain }) {
  ipcMain.handle('receipts:recent', (e, limit) => {
    try {
      return { ok: true, items: receipts.recent(Number(limit) || 10) };
    } catch (err) {
      return { ok: false, error: err.message, items: [] };
    }
  });
  ipcMain.handle('receipts:get', (e, runId) => {
    const id = String(runId || '');
    if (!/^r[0-9a-z-]{6,40}$/i.test(id)) return { ok: false, error: '请求编号不合法' };
    try {
      return Object.assign({ ok: true }, receipts.read(id));
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
};
