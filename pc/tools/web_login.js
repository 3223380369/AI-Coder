'use strict';

// 网页登录：开一个真窗口让用户自己登录，登录状态留在专用档案目录里。
// 为什么必须这么做：AI 的无界面浏览器默认用一次性临时档案，每次都是“新电脑”，
// 用户在里面登录过的东西它一点也看不到，于是要登录的站（邮箱、私信、会员文章、
// 公司后台）一律进不去。真窗口登录一次 + 共用同一份档案，才是真的共用登录态。
//
// 注意安全边界：这里只共享给用户自己点的那些站，不导出、不外发 cookie；
// 档案目录是本机应用数据目录下独立的一层，删掉就等于全部退出登录。

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const winproc = require('../core/winproc');
const profile = require('./_browser_profile');
const cdp = require('./_cdp');

function browserCandidates() {
  const env = process.env || {};
  const roots = [env['PROGRAMFILES(X86)'], env.ProgramFiles, env.PROGRAMFILES, env.LOCALAPPDATA].filter(Boolean);
  const list = [];
  for (const r of roots) {
    list.push(path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    list.push(path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  list.push('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
  list.push('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe');
  list.push('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  if (process.platform === 'darwin') {
    list.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    list.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  }
  return list;
}

function findBrowser() {
  for (const p of browserCandidates()) {
    try { if (p && fs.existsSync(p)) return p; } catch (_) {}
  }
  return '';
}

function normalizeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'about:blank';
  if (/^(https?|file|about):/i.test(s)) return s;
  return 'https://' + s;
}

// 用同一个档案开一个无界面实例，问它现在有哪些 cookie，按站点归并。
async function cookieSummary(browser) {
  const port = await cdp.freePort();
  const dir = profile.profileDir();
  const child = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--remote-debugging-port=' + port,
    '--user-data-dir=' + dir,
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true, env: winproc.ensureWindowsEnv(Object.assign({}, process.env)) });
  let sock = null;
  try {
    let pages = null;
    for (let i = 0; i < 80; i++) {
      try {
        pages = await cdp.httpJson(port, '/json/list');
        if (pages && pages.some(p => p.type === 'page')) break;
      } catch (_) {}
      await cdp.wait(250);
    }
    const page = (pages || []).find(p => p.type === 'page');
    if (!page || !page.webSocketDebuggerUrl) throw new Error('浏览器没有开调试端口，可能是被已有实例接管');
    sock = await cdp.connect(page.webSocketDebuggerUrl);
    let id = 0;
    const pend = new Map();
    sock.onMessage(text => {
      let m;
      try { m = JSON.parse(text); } catch (_) { return; }
      if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    });
    sock.onClose(() => { for (const [, fn] of pend) fn({ error: { message: '调试通道已断开' } }); pend.clear(); });
    const send = (method, params) => new Promise((resolve, reject) => {
      const i = ++id;
      const timer = setTimeout(() => { pend.delete(i); reject(new Error(method + ' 超时')); }, 20000);
      pend.set(i, m => { clearTimeout(timer); if (m.error) reject(new Error(m.error.message || '调试调用失败')); else resolve(m.result); });
      sock.send(JSON.stringify({ id: i, method, params: params || {} }));
    });
    await send('Network.enable');
    const r = await send('Network.getAllCookies');
    const cookies = (r && r.cookies) || [];
    const byHost = new Map();
    for (const c of cookies) {
      const host = String(c.domain || '').replace(/^\./, '');
      if (!host) continue;
      const cur = byHost.get(host) || { host, n: 0, session: 0 };
      cur.n += 1;
      if (!c.expires || c.expires < 0) cur.session += 1;
      byHost.set(host, cur);
    }
    const list = Array.from(byHost.values()).sort((a, b) => b.n - a.n);
    // 让浏览器自己退出，别硬杀：硬杀会留下锁住档案的文件句柄，下次清空/登录都不利索。
    try { sock.close(); } catch (_) {}
    try { await send('Browser.close'); } catch (_) {}
    await cdp.wait(600);
    return { ok: true, total: cookies.length, hosts: list };
  } finally {
    try { if (sock) sock.close(); } catch (_) {}
    try { if (child && child.pid) winproc.killTree(child.pid); } catch (_) {}
  }
}

module.exports = {
  name: 'web_login',
  description: '打开一个真的浏览器窗口，让用户自己登录要登录的网站（邮箱、微博、知乎、B站、公司后台、会员内容等），登录状态保存在专用档案目录里，不会外发。登录之后用网页工具时勾上“带上登录状态”，AI 就能看见登录后才能看的内容。也能查现在存了哪些站点的登录状态，或者一键清空。',
  parameters: {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        description: 'open 打开登录窗口（默认）；status 查现在有哪些站点的登录状态；clear 清空全部登录状态',
        enum: ['open', 'status', 'clear'],
      },
      url: { type: 'string', description: '打开登录窗口时直接跳到的网址，比如 https://mail.qq.com；不填就停在空白页' },
    },
    required: [],
  },
  async run(args) {
    const action = String(args.action || 'open').toLowerCase();
    const dir = profile.profileDir();

    if (action === 'clear') {
      // Windows 上刚关掉的浏览器可能还有文件句柄没放干净，重试几次比直接报失败靠谱。
      let lastErr = null;
      for (let i = 0; i < 12; i++) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          await new Promise(r => setTimeout(r, 400));
        }
      }
      if (lastErr) {
        return { ok: false, output: '清空失败：' + (lastErr && lastErr.message || lastErr) + '\n可能还有浏览器窗口开着用这份档案，先把它关掉再试一次。' };
      }
      return { ok: true, output: '已清空浏览器登录状态（档案目录已删掉）。下次要登录的站需要重新登一次。\n档案目录：' + dir };
    }

    if (action === 'status') {
      const browser = findBrowser();
      if (!browser) return { ok: false, output: '没找到 Edge 或 Chrome，无法查看登录状态' };
      const info = profile.info();
      let s;
      try {
        s = await cookieSummary(browser);
      } catch (e) {
        return { ok: false, output: '查登录状态失败：' + (e && e.message || e) };
      }
      if (!s.total) {
        return { ok: true, output: '现在还没有任何登录状态。\n档案目录：' + dir + '\n要先点一次“打开登录窗口”，在弹出的窗口里把站登进去。' };
      }
      const lines = s.hosts.slice(0, 40).map(h => h.host + '（' + h.n + ' 条' + (h.session ? '，其中 ' + h.session + ' 条关掉窗口就失效' : '') + '）');
      return {
        ok: true,
        output: '现在存着这些站点的登录状态（共 ' + s.total + ' 条）：\n' + lines.join('\n')
          + (s.hosts.length > 40 ? '\n…还有 ' + (s.hosts.length - 40) + ' 个站点没列出来' : '')
          + '\n\n档案目录：' + dir + '\n档案大小：' + (info.bytes / 1024 / 1024).toFixed(1) + ' MB',
        data: s.hosts,
      };
    }

    // open：开一个带界面的真窗口，用同一个档案目录，用户在里面登录。
    const browser = findBrowser();
    if (!browser) return { ok: false, output: '没找到 Edge 或 Chrome，无法打开登录窗口' };
    const url = normalizeUrl(args.url);
    let child;
    try {
      child = spawn(browser, [
        '--no-first-run', '--no-default-browser-check', '--disable-extensions',
        '--user-data-dir=' + dir,
        '--new-window',
        url,
      ], { stdio: 'ignore', windowsHide: false, detached: true, env: winproc.ensureWindowsEnv(Object.assign({}, process.env)) });
      child.unref();
    } catch (e) {
      return { ok: false, output: '打开登录窗口失败：' + (e && e.message || e) };
    }
    return {
      ok: true,
      output: [
        '已经打开登录窗口，请在弹出的浏览器里登录。',
        '打开的地址：' + url,
        '登录完把窗口关掉就行，状态已经存下来了。',
        '之后让我看登录后的页面时，会带上这份登录状态。',
        '档案目录（删这里等于全部退出登录）：' + dir,
      ].join('\n'),
      keepOpen: true,
    };
  },
};
