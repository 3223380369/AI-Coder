'use strict';

const fs = require('fs');
const path = require('path');

// 工作区与本地运行 IPC：文件树、读写、目录选择、run:js、run:command。
module.exports = function registerWorkspaceIpc({ ipcMain, store, dialog, getWin, runner }) {
  const MIME = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
    '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
    '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4',
    '.webm': 'video/webm', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  };

  // 把网页里指向同目录/子目录的相对资源读进来内联，预览时不再依赖外部路径。
  // 只认工作区内的文件；超出工作区、绝对路径、网络地址、锚点和 data: 都原样保留。
  function inlineHtml({ file, html }) {
    const root = path.resolve(store.workspace());
    const baseDir = path.resolve(root, path.dirname(String(file || '')));
    let total = 0;
    const LIMIT = 24 * 1024 * 1024;
    const inside = (p) => p === root || p.startsWith(root + path.sep);
    const readAs = (ref) => {
      if (!ref || /^(?:[a-z]+:|\/\/|#|data:|\/)/i.test(ref)) return null;
      const clean = ref.split(/[?#]/)[0];
      if (!clean) return null;
      const abs = path.resolve(baseDir, decodeURIComponent(clean));
      if (!inside(abs)) return null;
      // 允许再往上一层找：常见写法 ../assets/x.png，但不能出工作区。
      let st;
      try { st = fs.statSync(abs); } catch (_) { return null; }
      if (!st.isFile() || st.size > LIMIT) return null;
      if (total + st.size > LIMIT) return null;
      total += st.size;
      return { abs, buf: fs.readFileSync(abs), size: st.size };
    };

    let out = String(html || '');
    // 样式表：整段换成 <style>，否则沙箱里外链样式多半加载不出来。
    out = out.replace(/<link\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi, (m, ref) => {
      const hit = readAs(ref);
      if (!hit) return m;
      const css = hit.buf.toString('utf8').replace(/<\/style/gi, '<\\/style');
      return '<style>\n' + css + '\n</style>';
    });
    // 图片/音视频/脚本：能识别类型的转成 data: 地址。
    out = out.replace(/(src\s*=\s*["'])([^"']+)(["'])/gi, (m, pre, ref, post) => {
      const hit = readAs(ref);
      if (!hit) return m;
      const mime = MIME[path.extname(hit.abs).toLowerCase()] || 'application/octet-stream';
      return pre + 'data:' + mime + ';base64,' + hit.buf.toString('base64') + post;
    });
    // 样式里的 url(...) 也一并内联。
    out = out.replace(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi, (m, ref) => {
      const hit = readAs(ref);
      if (!hit) return m;
      const mime = MIME[path.extname(hit.abs).toLowerCase()] || 'application/octet-stream';
      return 'url(data:' + mime + ';base64,' + hit.buf.toString('base64') + ')';
    });
    return out;
  }

  ipcMain.handle('workspace:tree', (e, rel) => {
    try { return { ok: true, ...store.tree(null, rel || '.', 4, store.getSettings().listCap) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:read', (e, rel) => {
    try { return { ok: true, text: store.readFile(rel) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:write', (e, { rel, text }) => {
    try { return { ok: true, path: store.writeFile(rel, text) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:delete', (e, rel) => {
    // 删不存在的路径要如实说，不能返回成功：否则界面会显示“已删除”，实际什么都没发生。
    try {
      const p = store.safeJoin(store.workspace(), rel);
      if (!fs.existsSync(p)) return { ok: false, error: '路径不存在：' + rel };
      return { ok: true, path: store.deletePath(rel) };
    }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:set', async () => {
    const r = await dialog.showOpenDialog(getWin(), { properties: ['openDirectory'] });
    if (r.canceled) return { ok: false };
    try { return { ok: true, root: store.setWorkspace(r.filePaths[0]) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('workspace:inlineHtml', (e, { file, html }) => {
    try { return { ok: true, html: inlineHtml({ file, html }) }; }
    catch (err) { return { ok: false, error: err.message }; }
  });
  ipcMain.handle('run:js', async (e, { code, cwd }) => runner.runJs(code, cwd || store.workspace()));
  ipcMain.handle('run:command', async (e, { cmd, cwd }) => runner.runCommand(cmd, cwd || store.workspace()));
};
