'use strict';

// 设置页里的「网页登录状态」入口。
// 三个按钮都走同一个工具（tools/web_login.js），界面不自己拼逻辑，免得两边说法不一致。
const webLogin = require('../../tools/web_login');

module.exports = function registerWebLoginIpc({ ipcMain }) {
  const run = async (args) => {
    try {
      const r = await webLogin.run(args || {});
      return { ok: !!(r && r.ok), output: String((r && r.output) || ''), keepOpen: !!(r && r.keepOpen) };
    } catch (e) {
      return { ok: false, output: '出错：' + ((e && e.message) || e) };
    }
  };

  ipcMain.handle('weblogin:open', async (e, url) => run({ action: 'open', url: String(url || '') }));
  ipcMain.handle('weblogin:status', async () => run({ action: 'status' }));
  ipcMain.handle('weblogin:clear', async () => run({ action: 'clear' }));
};
