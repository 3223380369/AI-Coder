'use strict';

// 通用文件/目录选择 IPC。所有对话框都从注入的 getWin() 取当前窗口，避免窗口重建后引用失效。
module.exports = function registerDialogsIpc({ ipcMain, dialog, getWin }) {
  ipcMain.handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(getWin(), { properties: ['openDirectory'] });
    return r.canceled ? '' : r.filePaths[0];
  });
  ipcMain.handle('dialog:file', async (e, opts) => {
    const r = await dialog.showOpenDialog(getWin(), Object.assign({ properties: ['openFile'] }, opts || {}));
    return r.canceled ? '' : r.filePaths[0];
  });
  ipcMain.handle('dialog:save', async (e, opts) => {
    const r = await dialog.showSaveDialog(getWin(), opts || {});
    return r.canceled ? '' : r.filePath;
  });
  ipcMain.handle('dialog:media', async () => {
    const r = await dialog.showOpenDialog(getWin(), {
      title: '选择音频或视频（本地离线转写，不上传）',
      properties: ['openFile'],
      filters: [
        { name: '音频/视频', extensions: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'wma', 'amr', 'mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'm4v', 'ts'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    });
    return r.canceled ? '' : r.filePaths[0];
  });
  ipcMain.handle('dialog:pickFile', async (e, kind) => {
    const k = String(kind || 'model');
    const filters = k === 'image'
      ? [{ name: '扩散模型', extensions: ['gguf', 'safetensors', 'ckpt'] }]
      : k === 'audio'
        ? [{ name: '音频模型', extensions: ['gguf'] }]
        : [{ name: '模型文件', extensions: ['gguf', 'safetensors'] }];
    const r = await dialog.showOpenDialog(getWin(), { properties: ['openFile'], filters });
    return r.canceled ? null : (r.filePaths[0] || null);
  });
  ipcMain.handle('dialog:pickDir', async () => {
    const r = await dialog.showOpenDialog(getWin(), { properties: ['openDirectory'] });
    return r.canceled ? null : (r.filePaths[0] || null);
  });
};
