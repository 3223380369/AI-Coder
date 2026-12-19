'use strict';

// 系统壳层 IPC：打开路径、在文件夹中显示、外链、广告拦截统计、剪贴板。
module.exports = function registerSystemIpc({ ipcMain, shell, clipboard, adblock }) {
  ipcMain.handle('app:openPath', (e, p) => { shell.openPath(p); return true; });
  ipcMain.handle('app:reveal', (e, p) => { try { shell.showItemInFolder(p); } catch (_) {} return true; });
  ipcMain.handle('app:openExternal', (e, u) => { shell.openExternal(u); return true; });
  ipcMain.handle('browser:stats', () => ({ rules: adblock.count, blocked: adblock.blocked }));
  ipcMain.handle('clipboard:read', () => clipboard.readText());
};
