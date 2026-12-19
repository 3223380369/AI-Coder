'use strict';

// 会话域 IPC：列表、读写、重命名、导出/恢复、回收站。
// 只依赖注入的 store/dialog/path/os 和窗口 getter，不直接碰主进程全局。
module.exports = function registerSessionsIpc({ ipcMain, store, dialog, getWin, path, os }) {
  ipcMain.handle('sessions:list', () => store.listSessions());
  ipcMain.handle('sessions:get', (e, id) => store.getSession(id));
  ipcMain.handle('sessions:save', (e, { id, messages, title }) => store.saveSession(id, messages, title));
  ipcMain.handle('sessions:new', () => store.saveSession(store.newId(), [], '新对话'));
  ipcMain.handle('sessions:delete', (e, id) => store.removeSession(id));
  ipcMain.handle('sessions:rename', (e, { id, title }) => {
    try { return { ok: true, ...(store.renameSession(id, title)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('sessions:export', async (e, id) => {
    try {
      const entry = (store.listSessions().items || []).find(x => x.id === id);
      const name = (entry && entry.title || '对话').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);
      const r = await dialog.showSaveDialog(getWin(), { defaultPath: path.join(os.homedir(), 'Desktop', name + '.json'), filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (r.canceled) return { ok: false };
      return store.exportSession(id, r.filePath);
    } catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('sessions:restore', (e, file) => store.restoreSession(file));
  ipcMain.handle('sessions:trash', () => store.listTrash());
  ipcMain.handle('sessions:purge', (e, file) => {
    try { return { ok: true, ...(store.purgeTrash(file)) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('sessions:purgeAll', () => {
    try { return store.purgeAllTrash(); }
    catch (err) { return { ok: false, error: err.message }; }
  });
};
