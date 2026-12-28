'use strict';

// 环境自检的界面入口：查一遍、缺什么补什么。
// 只把真实检测结果和真实下载结果回给界面，不做“应该没问题”的判断。
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const envCheck = require('../../core/env-check');
const bootstrap = require('../../tools/runtime_bootstrap');

function runtimeDir() {
  return path.join(__dirname, '..', '..', 'runtime');
}

async function downloadTo(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'AI-Coder-env-check' } });
  if (!res.ok) throw new Error('下载失败 HTTP ' + res.status);
  if (!res.body) throw new Error('服务器没有返回文件流');
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
  const size = fs.statSync(dest).size;
  if (!size) throw new Error('下载得到空文件');
  return size;
}

// 用随程序自带的解压命令，免得依赖系统里有没有装压缩软件。
function unzipTo(zip, dest) {
  return new Promise((resolve) => {
    const bb = path.join(runtimeDir(), 'busybox', 'unzip.exe');
    if (!fs.existsSync(bb)) return resolve(false);
    const p = spawn(bb, ['-o', '-q', zip, '-d', dest], { windowsHide: true });
    p.on('error', () => resolve(false));
    p.on('close', (code) => resolve(code === 0));
  });
}

function findFile(dir, name) {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.name.toLowerCase() === String(name).toLowerCase()) return p;
    }
  }
  return '';
}

// 可联网自动补的运行时，直链与「补运行环境」工具保持一致，国内优先。
const DL = {
  python: {
    win: 'https://www.python.org/ftp/python/3.12.7/python-3.12.7-embed-amd64.zip',
    linux: 'https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.12.16+20261215-x86_64-unknown-linux-gnu-install_only.tar.gz',
  },
  node: {
    win: 'https://registry.npmmirror.com/-/binary/node/v22.23.2/node-v22.23.2-win-x64.zip',
    linux: 'https://registry.npmmirror.com/-/binary/node/v22.23.2/node-v22.23.2-linux-x64.tar.gz',
  },
};

module.exports = function registerEnvIpc({ ipcMain, store, getWin }) {
  ipcMain.handle('env:check', async (e, opts) => {
    try {
      const settings = store.getSettings();
      const r = await envCheck.check(settings, { fast: !!(opts && opts.fast) });
      return r;
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  ipcMain.handle('env:repair', async (e, id) => {
    try {
      const settings = store.getSettings();
      const item = (envCheck.ITEMS || []).find(x => x.id === String(id || ''));
      if (!item) return { ok: false, error: '没有这一项：' + id };
      if (item.fix === 'manual') {
        return { ok: false, action: 'manual', name: item.name, links: item.links || [], hint: item.how };
      }
      if (item.fix === 'reinstall') {
        return {
          ok: false, action: 'reinstall', name: item.name,
          hint: '这个组件是随程序打包的，自动下载补不回来。请重新运行安装包并选「修复」，或把安装包解开后把 runtime 文件夹里的对应子目录拷回程序目录。',
        };
      }
      if (item.fix === 'download-tool') {
        if (!item.url) return { ok: false, error: '没有为 ' + item.name + ' 准备下载地址' };
        const toolsDir = path.join(runtimeDir(), 'tools', item.id);
        fs.mkdirSync(toolsDir, { recursive: true });
        const isSingle = /\.exe(\?|$)/i.test(item.url);
        const tmpFile = path.join(os.tmpdir(), 'aicoder-' + item.id + (isSingle ? '.exe' : '.zip'));
        let size = 0;
        try {
          size = await downloadTo(item.url, tmpFile);
        } catch (err) {
          return { ok: false, action: 'download-tool', name: item.name, error: '下载失败：' + ((err && err.message) || err) };
        }
        let target = '';
        if (isSingle) {
          target = path.join(toolsDir, item.pick);
          fs.copyFileSync(tmpFile, target);
        } else {
          const ok = await unzipTo(tmpFile, toolsDir);
          if (!ok) return { ok: false, action: 'download-tool', name: item.name, error: '解压失败' };
          // 有些包里还套一层版本号目录，拍平，免得路径里多一层
          const ents = fs.readdirSync(toolsDir, { withFileTypes: true });
          if (ents.length === 1 && ents[0].isDirectory()) {
            const inner = path.join(toolsDir, ents[0].name);
            for (const name of fs.readdirSync(inner)) {
              try { fs.renameSync(path.join(inner, name), path.join(toolsDir, name)); } catch (_) {}
            }
            fs.rmSync(inner, { recursive: true, force: true });
          }
          target = findFile(toolsDir, item.pick);
        }
        try { fs.unlinkSync(tmpFile); } catch (_) {}
        if (!target) return { ok: false, action: 'download-tool', name: item.name, error: '装是装上了，但没找到主程序 ' + item.pick };
        return { ok: true, action: 'download-tool', name: item.name, output: '已装到 ' + target + '（' + Math.round(size / 1024 / 1024) + 'MB）' };
      }
      if (item.fix === 'download') {
        const name = item.downloadName || item.id;
        const plat = process.platform === 'win32' ? 'win' : 'linux';
        const url = (DL[name] || {})[plat];
        if (!url) return { ok: false, error: '没有为 ' + name + ' 准备下载直链' };
        const workspace = String((settings && settings.workspace) || process.cwd());
        const r = await bootstrap.run({ name, url, platform: plat }, { settings, workspace });
        return { ok: !!(r && r.ok), action: 'download', name: item.name, output: String((r && r.output) || '') };
      }
      return { ok: false, error: '这一项没有可用的补齐方式' };
    } catch (err) {
      return { ok: false, error: String((err && err.message) || err) };
    }
  });

  // 启动九秒后自己悄悄查一遍：缺组件就推给界面挂提示条。
  // 不弹模态框、不阻塞使用——用户完全可能在纯文字问答里根本用不到缺的那块。
  setTimeout(async () => {
    try {
      const r = await envCheck.check(store.getSettings(), { fast: true });
      const w = typeof getWin === 'function' ? getWin() : null;
      if (w && !w.isDestroyed()) w.webContents.send('env:report', r);
    } catch (_) {}
  }, 9000);
};
