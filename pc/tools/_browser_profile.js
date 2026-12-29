'use strict';

// 浏览器登录态专用目录。
// 想法很直接：AI 要看登录后的页面，就得和用户共用一份浏览器档案。
// 单独开一个目录放 cookie、localStorage，用户在真窗口里登录一次，之后 AI 的无界面浏览器
// 带着同一个目录跑，就是登录状态。用临时目录每次都是“新电脑”，永远登不进去。
const fs = require('fs');
const os = require('os');
const path = require('path');

function baseDir() {
  if (process.env.AICODER_BROWSER_PROFILE) return process.env.AICODER_BROWSER_PROFILE;
  if (process.platform === 'win32') {
    const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(roaming, 'AI码匠', 'browser-profile');
  }
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'AI码匠', 'browser-profile');
  return path.join(os.homedir(), '.config', 'AI码匠', 'browser-profile');
}

function profileDir(make) {
  const dir = baseDir();
  if (make !== false) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch (_) {}
  }
  return dir;
}

function cookiesFile() {
  // 新版浏览器把 cookie 库挪到了 Default\Network 下面，旧版在 Default 下面，两个都认。
  const dir = profileDir(false);
  const newer = path.join(dir, 'Default', 'Network', 'Cookies');
  if (fs.existsSync(newer)) return newer;
  return path.join(dir, 'Default', 'Cookies');
}

function sizeOfDir(p) {
  let total = 0;
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of list) {
      const full = path.join(dir, e.name);
      try {
        if (e.isDirectory()) walk(full, depth + 1);
        else total += fs.statSync(full).size;
      } catch (_) {}
    }
  };
  walk(p, 0);
  return total;
}

function info() {
  const dir = profileDir(false);
  const db = cookiesFile();
  let has = false;
  let at = 0;
  try {
    const st = fs.statSync(db);
    has = st.size > 0;
    at = st.mtimeMs;
  } catch (_) {}
  return {
    dir,
    exists: (() => { try { return fs.statSync(dir).isDirectory(); } catch (_) { return false; } })(),
    cookiesFile: db,
    hasCookies: has,
    cookiesAt: at,
    bytes: (() => { try { return sizeOfDir(dir); } catch (_) { return 0; } })(),
  };
}

module.exports = { profileDir, cookiesFile, info };
