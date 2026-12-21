'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { inside } = require('./_common');
const winproc = require('../core/winproc');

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

function freePort() {
  return new Promise(resolve => {
    const s = net.createServer();
    s.once('error', () => resolve(9333));
    s.listen(0, '127.0.0.1', () => {
      const p = s.address() && s.address().port;
      s.close(() => resolve(p));
    });
  });
}

function httpJson(port, p) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout: 1500 }, res => {
      let s = '';
      res.on('data', d => s += d);
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// 极简 WebSocket 客户端（只在运行环境没有全局 WebSocket 时启用）
function rawSocket(url) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: u.hostname, port: u.port || 80, path: u.pathname + (u.search || ''),
      headers: {
        Connection: 'Upgrade', Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': key,
      },
    });
    req.on('upgrade', (res, socket) => {
      socket.setNoDelay(true);
      let buf = Buffer.alloc(0);
      const handlers = { message: null, close: null };
      const emit = (text) => { if (handlers.message) handlers.message(text); };
      const frames = [];
      let frag = '';
      socket.on('data', chunk => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 2) {
          const b0 = buf[0];
          const b1 = buf[1];
          const opcode = b0 & 0x0f;
          const masked = (b1 & 0x80) === 0x80;
          let len = b1 & 0x7f;
          let off = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2); off = 4;
          } else if (len === 127) {
            if (buf.length < 10) return;
            len = Number(buf.readBigUInt64BE(2)); off = 10;
          }
          const maskLen = masked ? 4 : 0;
          if (buf.length < off + maskLen + len) return;
          let payload = buf.slice(off + maskLen, off + maskLen + len);
          if (masked) {
            const mask = buf.slice(off, off + 4);
            payload = Buffer.from(payload);
            for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
          }
          buf = buf.slice(off + maskLen + len);
          if (opcode === 0x8) { if (handlers.close) handlers.close(); try { socket.end(); } catch (_) {} return; }
          if (opcode === 0x9) { writeFrame(socket, 0xa, payload); continue; }
          if (opcode === 0x1) {
            const s = payload.toString('utf8');
            if ((b0 & 0x80) === 0) { frag += s; continue; }
            if (frag) { frag += s; emit(frag); frag = ''; } else emit(s);
          } else if (opcode === 0x0) {
            frag += payload.toString('utf8');
            if ((b0 & 0x80) === 0x80) { emit(frag); frag = ''; }
          }
        }
      });
      socket.on('error', () => { if (handlers.close) handlers.close(); });
      socket.on('close', () => { if (handlers.close) handlers.close(); });
      resolve({
        send(text) { writeFrame(socket, 0x1, Buffer.from(text, 'utf8')); },
        onMessage(fn) { handlers.message = fn; },
        onClose(fn) { handlers.close = fn; },
        close() { try { socket.end(); } catch (_) {} },
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function writeFrame(socket, opcode, payload) {
  const len = payload.length;
  let header;
  const mask = crypto.randomBytes(4);
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = 0x80 | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode;
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  try { socket.write(Buffer.concat([header, mask, masked])); } catch (_) {}
}

async function connect(url) {
  if (typeof WebSocket === 'function') {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('连接调试通道超时')), 8000);
      ws.onopen = () => { clearTimeout(t); res(); };
      ws.onerror = () => { clearTimeout(t); rej(new Error('调试通道连接失败')); };
    });
    return {
      send: (text) => ws.send(text),
      onMessage: (fn) => { ws.onmessage = (e) => fn(String(e.data)); },
      onClose: (fn) => { ws.onclose = fn; },
      close: () => { try { ws.close(); } catch (_) {} },
    };
  }
  return rawSocket(url);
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
  description: '用真实浏览器内核打开本地网页或网址，按脚本做按键、手指滑动、点击、等待，并回读页面里的数值和截图，用来证明页面真的能动、能响应操作，而不是只看静态截图。适合验证自己做的小游戏、交互页面和小工具。',
  parameters: {
    type: 'object',
    properties: {
      target: { type: 'string', description: '工作区里的网页文件路径，或 http(s) 网址' },
      width: { type: 'integer', description: '视口宽度，默认 412' },
      height: { type: 'integer', description: '视口高度，默认 780' },
      steps: {
        type: 'array',
        description: '动作序列。每项是对象：{type:"wait",ms} 等待；{type:"key",key:"ArrowUp"} 按键；{type:"touch",dx,dy} 从画布中心滑动手势；{type:"click",selector} 或 {type:"click",x,y}；{type:"eval",expression} 读页面数值；{type:"shot",name} 截图',
        items: { type: 'object' },
      },
      out_dir: { type: 'string', description: '截图输出目录（工作区内），默认 shots/web-test' },
    },
    required: ['target'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace;
    if (!ws) return { ok: false, output: '没有工作区' };
    const browser = findBrowser();
    if (!browser) return { ok: false, output: '没找到 Edge 或 Chrome，无法做页面自测' };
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
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-'));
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
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}
    };
    let sock = null;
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
        } else if (kind === 'click') {
          if (step.selector) {
            const r = await evalJs(`(()=>{const e=document.querySelector(${JSON.stringify(String(step.selector))});if(!e)return 'not-found';e.click();return 'clicked';})()`);
            results.push({ step: 'click', selector: step.selector, result: r });
          } else {
            const x = Math.round(Number(step.x) || width / 2);
            const y = Math.round(Number(step.y) || height / 2);
            await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
            await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
            results.push({ step: 'click', at: [x, y] });
          }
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
        output: '页面自测完成（' + results.length + ' 步）\n视口 ' + width + '×' + height + '\n' + JSON.stringify(results, null, 1).slice(0, 12000),
        data: results,
        file: finalShot,
      };
    } catch (e) {
      return { ok: false, output: '页面自测失败：' + e.message };
    } finally {
      try { if (sock) sock.close(); } catch (_) {}
      cleanup();
    }
  },
};
