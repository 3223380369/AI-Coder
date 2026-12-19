'use strict';

// 本地知识库 IPC：列表、入库、读取、打开目录、清空、删除、检索。
module.exports = function registerKbIpc({ ipcMain, kb, dialog, getWin, shell, fs, path, getBase }) {
  ipcMain.handle('kb:list', () => ({ docs: kb.loadDocs(), stats: kb.stats() }));
  ipcMain.handle('kb:addText', async (e, { title, text }) => {
    try { return { ok: true, doc: await kb.addDoc({ title, text, base: getBase() }) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('kb:addFile', async () => {
    const r = await dialog.showOpenDialog(getWin(), {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '资料', extensions: ['txt', 'md', 'json', 'js', 'ts', 'java', 'py', 'html', 'csv', 'log', 'xml', 'yml', 'yaml'] }],
    });
    if (r.canceled) return { ok: false, canceled: true };
    const added = [];
    const failed = [];
    for (const p of r.filePaths) {
      try {
        const text = fs.readFileSync(p, 'utf8');
        if (!text.trim()) { failed.push(path.basename(p) + '：空文件'); continue; }
        added.push(await kb.addDoc({ title: path.basename(p), text, source: p, base: getBase() }));
      } catch (err) { failed.push(path.basename(p) + '：' + err.message); }
    }
    return { ok: added.length > 0, added: added.length, failed, docs: added };
  });
  ipcMain.handle('kb:read', (e, id) => kb.readDoc(id));
  ipcMain.handle('kb:openDir', async () => {
    const err = await shell.openPath(kb.kbDir());
    return err ? { ok: false, error: err } : { ok: true, path: kb.kbDir() };
  });
  ipcMain.handle('kb:clear', () => ({ ok: true, removed: kb.clearAll() }));
  ipcMain.handle('kb:remove', (e, id) => { kb.removeDoc(id); return true; });
  ipcMain.handle('kb:search', (e, q) => kb.search(q, getBase(), 5));
};
