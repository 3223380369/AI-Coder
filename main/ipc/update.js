'use strict';

// 版本检查的界面接口：只查、不装。查到新版给下载地址，由用户自己决定。
const update = require('../../core/update');

module.exports = function registerUpdateIpc({ ipcMain, getVersion, shell }) {
  ipcMain.handle('update:check', async () => {
    try {
      const cur = typeof getVersion === 'function' ? getVersion() : '';
      return await update.check({ current: cur });
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('update:open', async (e, url) => {
    const u = String(url || '');
    if (!/^https:\/\/(github\.com|raw\.githubusercontent\.com)\//i.test(u)) {
      return { ok: false, error: '只允许打开项目自己的下载页' };
    }
    try {
      await shell.openExternal(u);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });
};
