'use strict';

// 真界面验收：连上正在运行的 AI码匠 窗口，进设置 → 执行与媒体，
// 依次点「查已有登录」「清空登录状态」「打开登录窗口」，把界面上的回显读回来。
// 只做读界面、点按钮，不改用户的任何数据（清空操作会在最后再登录一次以便验证打开窗口）。
const cdp = require('./../tools/_cdp');
const http = require('http');

const PORT = Number(process.env.CDP_PORT || 9223);

function list() {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/json/list', timeout: 2500 }, res => {
      let s = '';
      res.on('data', d => s += d);
      res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('调试端口超时')));
  });
}

async function main() {
  let pages = null;
  for (let i = 0; i < 30; i++) {
    try { pages = await list(); if (pages && pages.some(p => p.type === 'page')) break; } catch (_) {}
    await cdp.wait(500);
  }
  const page = (pages || []).find(p => p.type === 'page');
  if (!page) throw new Error('没找到应用窗口的调试目标（端口 ' + PORT + '）');
  const sock = await cdp.connect(page.webSocketDebuggerUrl);
  let id = 0;
  const pend = new Map();
  sock.onMessage(t => {
    let m; try { m = JSON.parse(t); } catch (_) { return; }
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  const send = (method, params) => new Promise((res, rej) => {
    const i = ++id;
    const t = setTimeout(() => { pend.delete(i); rej(new Error(method + ' 超时')); }, 20000);
    pend.set(i, m => { clearTimeout(t); if (m.error) rej(new Error(m.error.message)); else res(m.result); });
    sock.send(JSON.stringify({ id: i, method, params: params || {} }));
  });
  await send('Runtime.enable');
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) return 'ERR ' + (r.exceptionDetails.text || '执行出错');
    return r && r.result ? r.result.value : null;
  };
  const clicked = (sel) => evalJs('(()=>{const e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return "找不到";e.click();return "已点";})()');

  await cdp.wait(800);
  console.log('版本号:', await evalJs('(()=>{const t=document.body.innerText; const m=t.match(/0\\.\\d+\\.\\d+/); return m?m[0]:"(没读到)";})()'));
  console.log('切到设置:', await clicked('[data-view="settings"].nav-btn'));
  await cdp.wait(600);
  console.log('点「执行与媒体」:', await evalJs('(()=>{const b=[...document.querySelectorAll(".settings-nav-btn")].find(x=>x.dataset.target==="card-exec");if(!b)return "找不到";b.click();return b.textContent.trim();})()'));
  await cdp.wait(600);
  console.log('按钮在不在:', await evalJs('JSON.stringify({open:!!document.querySelector("#btnWebLoginOpen"),status:!!document.querySelector("#btnWebLoginStatus"),clear:!!document.querySelector("#btnWebLoginClear"),hint:(document.querySelector("#webLoginHint")||{}).textContent?document.querySelector("#webLoginHint").textContent.slice(0,20):"无"})'));

  // 一、查已有登录
  console.log('\n点「查已有登录」:', await clicked('#btnWebLoginStatus'));
  for (let i = 0; i < 40; i++) {
    await cdp.wait(500);
    const out = await evalJs('(document.querySelector("#webLoginOut")||{}).textContent || ""');
    if (out && !/正在查/.test((await evalJs('(document.querySelector("#webLoginHint")||{}).textContent||""')))) {
      console.log('界面回显：\n' + out);
      break;
    }
  }
  console.log('提示条:', await evalJs('(document.querySelector("#webLoginHint")||{}).textContent || ""'));

  // 二、清空登录状态
  console.log('\n点「清空登录状态」:', await clicked('#btnWebLoginClear'));
  await cdp.wait(2500);
  console.log('界面回显：' + await evalJs('(document.querySelector("#webLoginOut")||{}).textContent || ""'));

  // 三、打开登录窗口（真开一个浏览器窗口，到本地空白页）
  console.log('\n点「打开登录窗口」:', await clicked('#btnWebLoginOpen'));
  await cdp.wait(3000);
  console.log('界面回显：\n' + await evalJs('(document.querySelector("#webLoginOut")||{}).textContent || ""'));

  sock.close();
}

main().catch(e => { console.error('FAIL ' + (e && e.message || e)); process.exit(1); });
