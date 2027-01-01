'use strict';

// 系统壳层 IPC：打开路径、在文件夹中显示、外链、广告拦截统计、剪贴板。
// adblock 统计必须通过 getter 取当前对象：main.js 的 compileAdblock() 是整体重新赋值，
// 注册时直接捕获对象引用会永远停留在初始的 count:0，统计就变成写死的 0。
module.exports = function registerSystemIpc({ ipcMain, shell, clipboard, getAdblockStats }) {
  ipcMain.handle('app:openPath', (e, p) => { shell.openPath(p); return true; });
  ipcMain.handle('app:reveal', (e, p) => { try { shell.showItemInFolder(p); } catch (_) {} return true; });
  ipcMain.handle('app:openExternal', (e, u) => { shell.openExternal(u); return true; });
  ipcMain.handle('browser:stats', () => {
    try { return getAdblockStats ? getAdblockStats() : { rules: 0, blocked: 0, enabled: false }; }
    catch (err) { return { rules: 0, blocked: 0, enabled: false, error: (err && err.message) || String(err) }; }
  });
  ipcMain.handle('clipboard:read', () => clipboard.readText());
};
