'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const { inside } = require('./_common');
const winproc = require('../core/winproc');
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

const { freePort, httpJson, wait, connect } = require('./_cdp');

// 给页面上的可点可填元素编上号，让模型对着编号操作，不用猜选择器。
// 编号只写在本次注入的 data-ca-ref 属性上，每次快照前会清掉重排。
function snapshotScript() {
  return `(() => {
  const old = document.querySelectorAll('[data-ca-ref]');
  for (let i = 0; i < old.length; i++) old[i].removeAttribute('data-ca-ref');
  const sel = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=textbox],[role=searchbox],[contenteditable=true],[onclick]';
  const nodes = Array.prototype.slice.call(document.querySelectorAll(sel));
  const roleOf = (el) => {
    const tag = String(el.tagName || '').toLowerCase();
    const role = String(el.getAttribute && el.getAttribute('role') || '').toLowerCase();
    if (role === 'button' || tag === 'button' || tag === 'summary') return '按钮';
    if (role === 'link' || tag === 'a') return '链接';
    if (role === 'tab') return '标签页';
    if (role === 'menuitem') return '菜单项';
    if (role === 'checkbox') return '勾选';
    if (role === 'radio') return '单选';
    if (role === 'textbox' || role === 'searchbox') return '输入框';
    if (tag === 'select') return '下拉';
    if (tag === 'textarea') return '多行框';
    if (tag === 'input') {
      const t = String(el.type || 'text').toLowerCase();
      if (t === 'checkbox') return '勾选';
      if (t === 'radio') return '单选';
      if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return '按钮';
      if (t === 'file') return '选文件';
      if (t === 'range') return '滑杆';
      return '输入框';
    }
    if (el.isContentEditable) return '可编辑区';
    return '可点区域';
  };
  const nameOf = (el) => {
    const pick = (v) => String(v == null ? '' : v).replace(/\\s+/g, ' ').trim();
    const aria = pick(el.getAttribute && el.getAttribute('aria-label'));
    if (aria) return aria.slice(0, 50);
    const tag = String(el.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const ph = pick(el.getAttribute('placeholder'));
      if (ph) return ph.slice(0, 50);
      const tt = pick(el.getAttribute('title'));
      if (tt) return tt.slice(0, 50);
      const nm = pick(el.getAttribute('name'));
      if (nm) return nm.slice(0, 50);
    }
    const title = pick(el.getAttribute && el.getAttribute('title'));
    if (title) return title.slice(0, 50);
    const alt = pick(el.getAttribute && el.getAttribute('alt'));
    if (alt) return alt.slice(0, 50);
    const txt = pick(el.innerText || el.textContent || '');
    if (txt) return txt.slice(0, 50);
    const val = pick(el.value);
    if (val) return val.slice(0, 50);
    return '';
  };
  const out = [];
  let n = 0;
  for (let i = 0; i < nodes.length; i++) {
    if (n >= 300) break;
    const el = nodes[i];
    let box = null;
    try { box = el.getBoundingClientRect(); } catch (e) { box = null; }
    if (!box || box.width < 2 || box.height < 2) continue;
    let cs = null;
    try { cs = window.getComputedStyle(el); } catch (e) { cs = null; }
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0)) continue;
    const name = nameOf(el);
    if (!name) continue;
    n += 1;
    try { el.setAttribute('data-ca-ref', String(n)); } catch (e) {}
    let line = n + '. ' + roleOf(el) + '：' + name;
    if (el.disabled) line += '（禁用）';
    const tag = String(el.tagName || '').toLowerCase();
    if ((tag === 'input' || tag === 'textarea' || tag === 'select') && el.value) line += '（现值：' + String(el.value).slice(0, 30) + '）';
    out.push(line);
  }
  const head = '【页面】' + (document.title || '') + ' 【网址】' + location.href + ' 【能点能填】共 ' + n + ' 个';
  if (!n) return head + '\\n（这个页面上没有找到能点能填的东西）';
  return head + '\\n' + out.join('\\n') + '\\n【怎么用】点第几个写 点编号，填第几个写 填编号 加文字';
})()`;
}

function clickRefScript(ref) {
  return `(() => {
  const el = document.querySelector('[data-ca-ref="${ref}"]');
  if (!el) return '没有第 ${ref} 号（编号每次打开页面会重排，先要一次编号清单再点）';
  try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
  try { el.click(); } catch (e) { return '第 ${ref} 号点不动：' + (e && e.message || e); }
  return 'clicked@${ref}';
})()`;
}

function fillRefScript(ref, text) {
  const payload = JSON.stringify(String(text == null ? '' : text));
  return `(() => {
  const el = document.querySelector('[data-ca-ref="${ref}"]');
  if (!el) return '没有第 ${ref} 号（编号每次打开页面会重排，先要一次编号清单再填）';
  const text = ${payload};
  const tag = String(el.tagName || '').toLowerCase();
  try {
    if (tag === 'select') {
      const opts = Array.prototype.slice.call(el.options || []);
      const hit = opts.find(o => String(o.textContent || '').trim() === text) || opts.find(o => String(o.textContent || '').indexOf(text) >= 0) || opts.find(o => o.value === text);
      if (!hit) return '第 ${ref} 号下拉里没有「' + text + '」这一项，现有：' + opts.map(o => String(o.textContent || '').trim()).join(' / ');
      el.value = hit.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return 'typed@${ref}；' + el.value;
    }
    if (el.isContentEditable) {
      el.textContent = text;
    } else {
      el.focus();
      el.value = text;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return 'typed@${ref}；' + String(el.value != null ? el.value : el.textContent || '');
  } catch (e) { return '第 ${ref} 号填不进去：' + (e && e.message || e); }
})()`;
}

function vk(key) {
  const map = {
    ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27, Space: 32,
    Spacebar: 32, Tab: 9, Backspace: 8, Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34,
  };
  if (map[key] != null) return map[key];
  if (/^[a-zA-Z]$/.test(key)) return key.toUpperCase().charCodeAt(0);
  if (/^[0-9]$/.test(key)) return key.charCodeAt(0);
  return 0;
}

module.exports = {
  name: 'web_autotest',
  description: '用真实浏览器内核打开本地网页或网址，按脚本做按键、手指滑动、点击、等待，并回读页面里的数值和截图，用来证明页面真的能动、能响应操作，而不是只看静态截图。适合验证自己做的小游戏、交互页面和小工具。页面上的按钮、链接、输入框可以先要一份带编号的清单，再对着编号点或填，不用猜选择器。',
  parameters: {
    type: 'object',
    properties: {
      target: { type: 'string', description: '工作区里的网页文件路径，或 http(s) 网址' },
      width: { type: 'integer', description: '视口宽度，默认 412' },
      height: { type: 'integer', description: '视口高度，默认 780' },
      steps: {
        type: 'array',
        description: '动作序列。每项是对象：{type:"wait",ms} 等待；{type:"key",key:"ArrowUp"} 按键；{type:"touch",dx,dy} 从画布中心滑动手势；{type:"click",selector} 或 {type:"click",x,y}；{type:"snap"} 要一份带编号的网页清单；{type:"click",ref:编号} 按编号点；{type:"fill",ref:编号,text:"文字"} 按编号填；{type:"text"} 读页面文字；{type:"eval",expression} 读页面数值；{type:"shot",name} 截图',
        items: { type: 'object' },
      },
      out_dir: { type: 'string', description: '截图输出目录（工作区内），默认 shots/web-test' },
      login: { type: 'boolean', description: '带上浏览器登录状态：先在“网页登录”工具里登录过，这里勾上就能进需要登录的页面（看私信、会员内容、公司后台等）' },
    },
    required: ['target'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const browser = findBrowser();
    if (!browser) return { ok: false, output: '没找到 Edge 或 Chrome，无法做页面自测' };
    const useProfile = args.login === true;
    let url;
    const t = String(args.target || '').trim();
    if (!t) return { ok: false, output: '缺少 target' };
    if (/^(https?|file|data|about):/i.test(t)) url = t;
    else {
      let full;
      try { full = inside(ws, t); } catch (e) { return { ok: false, output: e.message }; }
      if (!fs.existsSync(full)) return { ok: false, output: '文件不存在：' + t };
      url = pathToFileURL(full).href;
    }
    const width = Math.max(240, Math.min(4096, Number(args.width) || 412));
    const height = Math.max(320, Math.min(4096, Number(args.height) || 780));
    const outDir = String(args.out_dir || 'shots/web-test').replace(/\\/g, '/');
    let outAbs;
    try { outAbs = inside(ws, outDir); } catch (e) { return { ok: false, output: '输出目录必须在工作区内' }; }
    fs.mkdirSync(outAbs, { recursive: true });
    const steps = Array.isArray(args.steps) ? args.steps.slice(0, 60) : [];
    const port = await freePort();
    // 勾了“带上登录状态”就用固定的档案目录，不勾就用一次性的临时目录（干净、互不影响）。
    const tmp = useProfile ? profile.profileDir() : fs.mkdtempSync(path.join(os.tmpdir(), 'wt-'));
    const { spawn } = require('child_process');
    let child;
    try {
      child = spawn(browser, [
        '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
        '--disable-extensions', '--force-device-scale-factor=1',
        '--remote-debugging-port=' + port,
        '--user-data-dir=' + tmp,
        '--window-size=' + width + ',' + height,
        url,
      ], { stdio: 'ignore', windowsHide: true, env: winproc.ensureWindowsEnv(Object.assign({}, process.env)) });
    } catch (e) {
      return { ok: false, output: '浏览器启动失败：' + e.message };
    }
    const cleanup = () => {
      try { if (child && child.pid) winproc.killTree(child.pid); } catch (_) {}
      // 登录档案要留着，下次还要接着用，不能删。
      if (!useProfile) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {} }
    };
    let sock = null;
    // 走正常关闭流程，让浏览器把 cookie 写回档案。
    // 直接杀进程的话，登录状态可能只停在内存里，下一次就白登了。
    let graceful = null;
    try {
      let pages = null;
      for (let i = 0; i < 80; i++) {
        try {
          pages = await httpJson(port, '/json/list');
          if (pages && pages.some(p => p.type === 'page')) break;
        } catch (_) {}
        await wait(250);
      }
      const page = (pages || []).find(p => p.type === 'page');
      if (!page || !page.webSocketDebuggerUrl) throw new Error('浏览器没有开调试端口，可能是被已有实例接管');
      sock = await connect(page.webSocketDebuggerUrl);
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
      await send('Page.enable');
      await send('Runtime.enable');
      graceful = async () => { try { await send('Browser.close'); } catch (_) {} };
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await wait(300);
      const evalJs = async (expression) => {
        const r = await send('Runtime.evaluate', { expression: String(expression), returnByValue: true, awaitPromise: true });
        if (r && r.exceptionDetails) return { error: (r.exceptionDetails.text || '执行出错') };
        return r && r.result ? r.result.value : null;
      };
      const shot = async (name) => {
        const r = await send('Page.captureScreenshot', { format: 'png' });
        const file = path.join(outAbs, (name || ('shot-' + Date.now())) .replace(/[^\w.-]+/g, '_') + '.png');
        fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
        return path.relative(ws, file).replace(/\\/g, '/');
      };
      const results = [];
      let lastSnap = '';
      let lastText = '';
      let canvas = null;
      const canvasBox = async () => {
        if (canvas) return canvas;
        canvas = await evalJs(`(()=>{const c=document.querySelector('canvas');if(!c)return null;const r=c.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})()`);
        return canvas;
      };
      for (const step of steps) {
        const kind = String(step && step.type || '').toLowerCase();
        if (kind === 'wait') {
          const ms = Math.max(0, Math.min(30000, Number(step.ms) || 300));
          await wait(ms);
          results.push({ step: 'wait', ms });
        } else if (kind === 'key') {
          const key = String(step.key || '');
          const code = vk(key);
          await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
          await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
          results.push({ step: 'key', key });
        } else if (kind === 'touch') {
          const box = await canvasBox();
          const cx = Math.round(Number(step.x) || (box ? box.x + box.w / 2 : width / 2));
          const cy = Math.round(Number(step.y) || (box ? box.y + box.h / 2 : height / 2));
          const dx = Number(step.dx) || 0;
          const dy = Number(step.dy) || 0;
          await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] });
          await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + dx, y: cy + dy }] });
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          results.push({ step: 'touch', from: [cx, cy], delta: [dx, dy] });
        } else if (kind === 'snap') {
          const text = await evalJs(snapshotScript());
          if (typeof text === 'string' && text) lastSnap = text;
          results.push({ step: 'snap', text: String(text == null ? '' : text) });
        } else if (kind === 'click') {
          if (step.ref != null && step.ref !== '') {
            const ref = Number(step.ref);
            if (!Number.isFinite(ref) || ref <= 0) {
              results.push({ step: 'click', ref: step.ref, result: '编号必须是正整数，先要一次编号清单' });
            } else {
              const r = await evalJs(clickRefScript(ref));
              results.push({ step: 'click', ref, result: r });
            }
          } else if (step.selector) {
            const r = await evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(String(step.selector))});if(!e)return 'not-found';e.click();return 'clicked';})()`);
            results.push({ step: 'click', selector: step.selector, result: r });
          } else {
            const x = Math.round(Number(step.x) || width / 2);
            const y = Math.round(Number(step.y) || height / 2);
            await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
            await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
            results.push({ step: 'click', at: [x, y] });
          }
        } else if (kind === 'fill' || kind === 'type') {
          const ref = Number(step.ref);
          if (!Number.isFinite(ref) || ref <= 0) {
            results.push({ step: kind, ref: step.ref, result: '编号必须是正整数，先要一次编号清单' });
          } else {
            const r = await evalJs(fillRefScript(ref, step.text != null ? step.text : (step.value != null ? step.value : '')));
            results.push({ step: 'fill', ref, text: String(step.text == null ? '' : step.text), result: r });
          }
        } else if (kind === 'text') {
          const v = await evalJs('(() => { const t = (document.body && document.body.innerText) || ""; return t.replace(/\\n{3,}/g, "\\n\\n").slice(0, 6000); })()');
          const textOut = String(v == null ? '' : v);
          lastText = textOut;
          results.push({ step: 'text', chars: textOut.length, text: textOut.slice(0, 600) });
        } else if (kind === 'eval') {
          const v = await evalJs(step.expression);
          results.push({ step: 'eval', expression: String(step.expression || '').slice(0, 160), value: v });
        } else if (kind === 'shot') {
          const f = await shot(step.name || ('step-' + results.length));
          results.push({ step: 'shot', file: f });
        } else {
          results.push({ step: kind || '(空)', skipped: true });
        }
      }
      const finalShot = await shot('final');
      results.push({ step: 'shot', file: finalShot, auto: true });
      return {
        ok: true,
        output: '页面自测完成（' + results.length + ' 步）\n视口 ' + width + '×' + height + '\n'
          + (lastSnap ? '这是最后一次要到的带编号网页清单（点第几号写 点编号，填第几号写 填编号 加文字）：\n' + lastSnap + '\n\n' : '')
          + (lastText ? '\n页面文字（前 6000 字）：\n' + lastText + '\n\n' : '')
          + JSON.stringify(results, null, 1).slice(0, 12000),
        data: results,
        snap: lastSnap,
        text: lastText,
        file: finalShot,
      };
    } catch (e) {
      return { ok: false, output: '页面自测失败：' + e.message };
    } finally {
      // 先好声好气让浏览器自己退出（它才会把 cookie 写回档案），再关调试通道、再收尾。
      if (graceful) {
        try { await graceful(); } catch (_) {}
        await wait(useProfile ? 900 : 150);
      }
      try { if (sock) sock.close(); } catch (_) {}
      cleanup();
    }
  },
};
