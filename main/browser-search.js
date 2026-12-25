'use strict';

// 程序自带的隐藏浏览器：给搜索引擎用，不弹窗、不抢焦点、不响铃。
//
// 为什么走这一层：网页搜索要拿到的结果，静态抓取已经拿不到了——页面内容是脚本拼的，
// 直接取源码只得到一个空壳。程序本身就是浏览器引擎，开一个看不见的窗口把页面真跑一遍，
// 再在页面里取结果，是唯一既准又不依赖外部服务的办法。
//
// 三条约束：
// 1. 只开一个窗口反复用，不开一堆，避免内存被吃掉（这机器本来就只有 16G）。
// 2. 同一时刻只跑一个页面，排队执行；搜索引擎对并发很敏感，也会算错页面状态。
// 3. 任何失败都要把窗口状态收拾干净，不能留下一个半死的窗口拖住后续请求。

const { BrowserWindow } = require('electron');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BLOCK_TITLE = /百度安全验证|安全验证|请完成验证|人机验证/;

let win = null;
let chain = Promise.resolve();

function sleep(ms) { return new Promise(r => setTimeout(r, Math.max(0, Number(ms) || 0))); }

function ensureWin() {
  if (win && !win.isDestroyed()) return win;
  win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    skipTaskbar: true,
    webPreferences: {
      images: false,
      javascript: true,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  try { win.webContents.setUserAgent(UA); } catch (_) {}
  // 隐藏窗口不给焦点、不发声、不许开新窗口
  try { win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); } catch (_) {}
  win.on('closed', () => { win = null; });
  return win;
}

function destroyWin() {
  try { if (win && !win.isDestroyed()) win.destroy(); } catch (_) {}
  win = null;
}

// 加载一个地址，等在页面里执行一段脚本，把脚本的返回值交回去。
async function renderOnce(url, script, opts) {
  const o = opts || {};
  const timeoutMs = Math.max(5000, Number(o.timeoutMs) || 20000);
  const waitMs = Math.max(0, Number(o.waitMs) || 1200);
  const w = ensureWin();
  let timer = null;
  const work = (async () => {
    await w.loadURL(String(url));
    // 页面 load 完不代表脚本跑完，搜索结果常常要再等一拍才铺满
    await sleep(waitMs);
    const title = String(w.webContents.getTitle() || '');
    if (BLOCK_TITLE.test(title)) throw new Error('搜索引擎弹出人机验证，这次没拿到结果');
    const rows = await w.webContents.executeJavaScript(String(script), true);
    return Array.isArray(rows) ? rows : [];
  })();
  const timeout = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error('网页渲染超时（' + Math.round(timeoutMs / 1000) + ' 秒）')), timeoutMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } catch (err) {
    // 超时或页面崩掉：这次窗口状态已经不可信，直接弃掉，下次重新建
    if (/超时|崩溃|destroyed|ERR_/i.test(String((err && err.message) || err))) destroyWin();
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// 对外只暴露这一个：排队、串行、失败不影响下一次。
function renderPage(url, script, opts) {
  const run = () => renderOnce(url, script, opts);
  const next = chain.then(run, run);
  // 链上只保结果，不让异常把整条链打断
  chain = next.then(() => {}, () => {});
  return next;
}

function dispose() { destroyWin(); }

module.exports = { renderPage, dispose };
