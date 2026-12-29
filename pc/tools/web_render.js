'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { inside, run } = require('./_common');
const profile = require('./_browser_profile');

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

function toUrl(target, ws) {
  const t = String(target || '').trim();
  if (!t) throw new Error('缺少 target');
  if (/^(https?|file|data|about):/i.test(t)) return t;
  const full = inside(ws, t);
  if (!fs.existsSync(full)) throw new Error('文件不存在：' + t);
  return pathToFileURL(full).href;
}

function shrink(p, max) {
  try {
    const st = fs.statSync(p);
    if (st.size <= max) return p;
    return p + ' (' + (st.size / 1024).toFixed(1) + ' KB)';
  } catch (_) { return p; }
}

module.exports = {
  name: 'web_render',
  description: '把本地网页或网址用真实浏览器内核渲染成截图（PNG）存进工作区，用来核对页面长什么样、有没有排版和中文问题。支持设定视口宽高和等待时间；生成的图可以直接给用户看。',
  parameters: {
    type: 'object',
    properties: {
      target: { type: 'string', description: '工作区里的网页文件路径（如 snake/index.html），或 http(s) 网址' },
      width: { type: 'integer', description: '视口宽度，默认 412（手机竖屏）' },
      height: { type: 'integer', description: '视口高度，默认 780' },
      wait_ms: { type: 'integer', description: '页面加载后等待毫秒再截图，默认 800' },
      out: { type: 'string', description: '输出图片相对工作区的路径，默认 renders/<名字>-<时间>.png' },
      full_page: { type: 'boolean', description: '是否截整页（默认只截视口）' },
      login: { type: 'boolean', description: '带上浏览器登录状态：先在“网页登录”工具里登录过，这里勾上就能截到登录后的页面' },
    },
    required: ['target'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const browser = findBrowser();
    if (!browser) return { ok: false, output: '没找到 Edge 或 Chrome，无法渲染网页' };
    let url;
    try { url = toUrl(args.target, ws); } catch (e) { return { ok: false, output: e.message }; }
    const width = Math.max(240, Math.min(4096, Number(args.width) || 412));
    const height = Math.max(320, Math.min(4096, Number(args.height) || 780));
    const waitMs = Math.max(0, Math.min(60000, Number(args.wait_ms == null ? 800 : args.wait_ms)));
    const base = path.basename(String(args.target).split(/[?#]/)[0]).replace(/[^\w.-]+/g, '_') || 'page';
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const rel = String(args.out || path.join('renders', base.replace(/\.[^.]+$/, '') + '-' + stamp + '.png')).replace(/\\/g, '/');
    let outAbs;
    try { outAbs = inside(ws, rel); } catch (e) { return { ok: false, output: '输出路径必须在工作区内：' + rel }; }
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    const tmp = args.login === true ? profile.profileDir() : fs.mkdtempSync(path.join(os.tmpdir(), 'wr-'));
    const argv = [
      '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--force-device-scale-factor=1',
      '--user-data-dir=' + tmp,
      '--window-size=' + width + ',' + height,
      '--virtual-time-budget=' + waitMs,
      '--screenshot=' + outAbs,
      url,
    ];
    const r = await run(browser, argv, { timeout: Math.max(30, Math.ceil(waitMs / 1000) + 45), cap: 4000 });
    let ok = false;
    let size = 0;
    try {
      const st = fs.statSync(outAbs);
      ok = st.size > 0;
      size = st.size;
    } catch (_) {}
    try { if (args.login !== true) fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
    if (!ok) {
      return { ok: false, output: '渲染失败：没有生成截图\n' + String(r.stderr || r.stdout || r.error || '').trim().slice(0, 600) };
    }
    return {
      ok: true,
      output: [
        '渲染完成',
        '来源: ' + args.target,
        '视口: ' + width + '×' + height + '，等待 ' + waitMs + ' 毫秒',
        '图片: ' + rel,
        '大小: ' + (size / 1024).toFixed(1) + ' KB',
      ].join('\n'),
      file: rel,
    };
  },
};
