'use strict';

// 静态抓取拿不到正文时的备用通道。
// 现在很多页面是“先跑脚本再出内容”，直接取 HTML 只能拿到半空壳子；
// 这里借容器里的无头浏览器把脚本跑完，再把整页转成纯文本给模型，省字数也更准。
//
// 它替代不了真浏览器截图（那个引擎不做排版和绘制），所以只在文字抓取上用，
// 而且默认关闭：开关打开才拉镜像，镜像走国内加速站，不随包。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const container = require('./container');
const net = require('net');
const dns = require('dns');

// —— 抓取目标安检 ——
// 这个兜底通道会把地址丢进容器让浏览器去访问。如果不加限制，只要有人给一个
// 指向本机或内网地址的网址（比如 127.0.0.1 上的管理后台、云主机元数据服务），
// 就等于借程序的手去读内网。主程序的静态抓取有拦截，这条路径以前没有，属于两套标准。
// 这里按 CWE-918 的通行做法：只放行 http/https，只放行常见网页端口，
// 私网/回环/链路本地/保留段一律拒绝，域名先解析再看解析出来的地址。
function ipIsPublic(ip) {
  if (!ip || !net.isIP(ip)) return false;
  let s = String(ip);
  // IPv4 映射进 IPv6 的写法（::ffff:10.0.0.1）要先拆回 IPv4 再判断
  if (/^::ffff:/i.test(s)) s = s.replace(/^::ffff:/i, '');
  if (net.isIPv4(s)) {
    const p = s.split('.').map(Number);
    if (p[0] === 0) return false;
    if (p[0] === 10) return false;
    if (p[0] === 127) return false;
    if (p[0] === 169 && p[1] === 254) return false;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false;
    if (p[0] === 192 && p[1] === 168) return false;
    if (p[0] === 192 && p[1] === 0 && p[2] === 0) return false;
    if (p[0] === 192 && p[1] === 0 && p[2] === 2) return false;
    if (p[0] === 198 && (p[1] === 18 || p[1] === 19)) return false;
    if (p[0] === 198 && p[1] === 51 && p[2] === 100) return false;
    if (p[0] === 203 && p[1] === 0 && p[2] === 113) return false;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return false;
    if (p[0] >= 240) return false;
    return true;
  }
  const low = s.toLowerCase();
  if (low === '::' || low === '::1') return false;
  if (/^fe80:/i.test(low)) return false;
  if (/^f[cd][0-9a-f]{2}:/i.test(low)) return false;
  return true;
}

const ALLOWED_PORTS = new Set([80, 443, 8080, 8443, 8000, 8880, 8888]);

function checkTarget(target) {
  return new Promise(resolve => {
    let u;
    try { u = new URL(target); } catch (_) { return resolve({ ok: false, error: '地址格式不对' }); }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return resolve({ ok: false, error: '只支持 http/https 地址' });
    const port = u.port ? Number(u.port) : (u.protocol === 'https:' ? 443 : 80);
    if (!ALLOWED_PORTS.has(port)) return resolve({ ok: false, error: '端口 ' + port + ' 不在允许范围，已拦下' });
    const host = String(u.hostname || '').replace(/^\[|\]$/g, '');
    if (!host) return resolve({ ok: false, error: '地址里没有主机名' });
    if (net.isIP(host)) {
      return resolve(ipIsPublic(host) ? { ok: true } : { ok: false, error: '目标是本机或内网地址，已拦下：' + host });
    }
    dns.lookup(host, { all: true }, (err, addrs) => {
      if (err || !addrs || !addrs.length) return resolve({ ok: false, error: '域名解析失败：' + host });
      const bad = addrs.find(a => !ipIsPublic(a.address));
      if (bad) return resolve({ ok: false, error: '域名指向本机或内网地址，已拦下：' + host });
      resolve({ ok: true });
    });
  });
}

const DEFAULT_IMAGE = 'lightpanda/browser:nightly';
const WSL = 'C:\\windows\\system32\\wsl.exe';

function settingsOf(s) {
  return s || {};
}

function imageRef(s) {
  const name = String(settingsOf(s).renderFetchImage || DEFAULT_IMAGE).trim() || DEFAULT_IMAGE;
  return name;
}

// 加速站只用于拉取，拉完给本地打回原名，后面一律用原名跑。
// 可以填多个，用逗号隔开，前一个拉不动就换下一个，最后再试官方源。
function mirrorList(s) {
  return String(settingsOf(s).renderFetchMirror == null ? '' : settingsOf(s).renderFetchMirror)
    .split(',').map(x => x.trim().replace(/\/+$/, '')).filter(Boolean);
}

function pullRef(s, mirror) {
  const name = imageRef(s);
  if (!mirror) return name;
  return mirror + '/' + name;
}

// 依次尝试的候选地址：配置里的加速站（可多个）→ 官方源
function pullCandidates(s) {
  const name = imageRef(s);
  const list = mirrorList(s).map(m => m + '/' + name);
  if (!list.includes(name)) list.push(name);
  return list;
}

function enabled(s) {
  return settingsOf(s).renderFetchEnabled === true;
}

function minChars(s) {
  const n = Number(settingsOf(s).renderFetchMinChars);
  return Number.isFinite(n) && n > 0 ? n : 600;
}

function timeoutSec(s) {
  const n = Number(settingsOf(s).renderFetchTimeoutSec);
  return Number.isFinite(n) && n >= 10 ? n : 90;
}

// 后端可能是 WSL 里的 docker，也可能是本机 docker/podman，命令入口不一样。
// 注意这里不能用 container.plan：它要求镜像已经存在，而我们要在镜像不存在时去拉。
async function backend(s) {
  let found = null;
  try { found = await container.detect(false); } catch (e) { return { ok: false, error: '容器探测失败：' + (e.message || e) }; }
  const ready = ((found && found.backends) || []).filter(b => b && b.ready);
  if (!ready.length) return { ok: false, error: '这台机器上没有能用的容器后端' };
  const want = String((s && s.sandboxContainerBackend) || 'auto').toLowerCase();
  const pickOf = name => ready.find(b => b.name === name);
  const bundled = ready.find(b => b.name === 'wsl-docker' && /aicoder/i.test(String(b.distro || '')));
  const wslFirst = pickOf('wsl-docker');
  const dockerFirst = pickOf('docker');
  const podmanFirst = pickOf('podman');
  let pick;
  if (want.indexOf('wsl-docker') === 0) {
    const d = want.includes(':') ? want.split(':')[1] : '';
    pick = d ? ready.find(b => b.name === 'wsl-docker' && String(b.distro || '').toLowerCase() === d.toLowerCase()) : (bundled || wslFirst);
  } else if (want === 'docker') {
    pick = dockerFirst || bundled || wslFirst;
  } else if (want === 'podman') {
    pick = podmanFirst;
  } else {
    pick = dockerFirst || bundled || wslFirst || podmanFirst;
  }
  if (!pick) return { ok: false, error: '设置指定的容器后端当前不可用' };
  if (pick.name === 'wsl-docker') {
    return { ok: true, file: WSL, prefix: ['-d', pick.distro, '-u', 'root', '--', 'docker'], backend: 'wsl-docker:' + pick.distro };
  }
  return { ok: true, file: pick.name, prefix: [], backend: pick.name };
}

function run(file, args, timeoutMs) {
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { WSL_UTF8: '1' }) });
    } catch (e) {
      return resolve({ ok: false, code: -1, out: '', err: e.message });
    }
    let out = '';
    let err = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { child.kill('SIGKILL'); } catch (_) {}
      resolve({ ok: false, code: -1, out, err: err + '\n超时（' + Math.round(timeoutMs / 1000) + ' 秒）', timedOut: true });
    }, timeoutMs || 60000);
    child.stdout.on('data', d => { out += d.toString('utf8'); });
    child.stderr.on('data', d => { err += d.toString('utf8'); });
    child.on('error', e => { err += '\n' + e.message; });
    child.on('close', code => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, code, out, err });
    });
  });
}

async function docker(args, timeoutMs) {
  const b = await backend(settingsOf(args && args.settings));
  // noBackend 是结构化标记：调用方不要靠错误文案判断后端是否可用。
  if (!b.ok) return { ok: false, code: -1, out: '', err: b.error, noBackend: true };
  const r = await run(b.file, b.prefix.concat(args.args || []), timeoutMs || 60000);
  r.prefix = b.prefix;
  r.file = b.file;
  return r;
}

// 镜像在不在。返回 { ok, present, image }
async function status(s) {
  const name = imageRef(s);
  const r = await docker({ settings: s, args: ['image', 'inspect', name] }, 30000);
  if (r.noBackend) return { ok: false, present: false, image: name, error: String(r.err || '这台机器上没有能用的容器后端').trim() };
  const present = !!r.ok;
  return { ok: true, present, image: name, enabled: enabled(s) };
}

// 首次使用：把镜像拉下来。走加速站的话，拉完再打回原名。
async function ensureImage(s, onLog) {
  const name = imageRef(s);
  const st = await status(s);
  if (!st.ok) return { ok: false, error: st.error || '容器后端不可用' };
  if (st.present) return { ok: true, already: true, image: name };

  const say = m => { try { onLog && onLog(m); } catch (_) {} };
  const refs = pullCandidates(s);
  const errors = [];

  for (const ref of refs) {
    // 之前拉过同名镜像，就不用再下一遍 150MB，改个名就行。
    if (ref !== name) {
      const have = await docker({ settings: s, args: ['image', 'inspect', ref] }, 20000);
      if (have.ok) {
        say('本机已有 ' + ref + '，直接改名复用');
        const tag0 = await docker({ settings: s, args: ['tag', ref, name] }, 30000);
        if (tag0.ok) {
          const after0 = await status(s);
          if (after0.present) return { ok: true, reused: true, image: name };
        }
      }
    }

    say('开始拉取镜像：' + ref + '（首次约 150MB，之后本机复用）');
    const pull = await docker({ settings: s, args: ['pull', ref] }, 600000);
    if (!pull.ok) {
      const msg = String(pull.err || pull.out || '').trim().split('\n').slice(-2).join(' ').slice(0, 240);
      errors.push(ref + '：' + msg);
      say('这个源没拉下来，换下一个：' + ref);
      continue;
    }
    if (ref !== name) {
      say('拉取完成，改回本地名：' + name);
      const tag = await docker({ settings: s, args: ['tag', ref, name] }, 30000);
      if (!tag.ok) { errors.push(ref + '：打标签失败'); continue; }
    }
    const after = await status(s);
    if (!after.present) { errors.push(ref + '：拉完仍找不到镜像'); continue; }
    say('镜像已就绪：' + name);
    return { ok: true, pulled: true, image: name, from: ref };
  }

  return { ok: false, image: name, error: '所有源都没拉下来 —— ' + errors.join(' ｜ ').slice(0, 600) };
}

function looksThin(text) {
  const t = String(text || '').replace(/\s+/g, '');
  return t.length < 40;
}

// 开关打开后第一次真要用它才拉镜像，多条页面同时兜底也只拉一次。
let pullOnce = null;
function ensureImageLazy(s) {
  if (!pullOnce) {
    pullOnce = ensureImage(s, () => {})
      .then(r => { if (!r || !r.ok) pullOnce = null; return r; })
      .catch(e => { pullOnce = null; return { ok: false, error: String(e && e.message || e) }; });
  }
  return pullOnce;
}

// 在容器里真正跑一次抓取。network 决定容器怎么连外网：
// 实测同一台机器上，容器网桥常常连不出去（页面加载超时、抓回来是空壳），
// 换成跟宿主共用网络就能抓到整页，所以两种都要试。
async function fetchOnce(s, image, target, network, sec) {
  const t0 = Date.now();
  const r = await docker({
    settings: s,
    args: ['run', '--rm', '--network', network, '-e', 'LIGHTPANDA_DISABLE_TELEMETRY=true', image,
      'lightpanda', 'fetch', '--dump', 'markdown', target],
  }, sec * 1000);
  const ms = Date.now() - t0;
  if (!r.ok) {
    const msg = String(r.err || r.out || '').trim().split('\n').slice(-3).join(' ').slice(0, 300);
    return { ok: false, network, ms, error: '抓取失败：' + (msg || '容器没有返回内容') };
  }
  // 日志行带 $time=... 前缀，是调试信息，不是页面内容，剔掉再交给模型。
  const lines = String(r.out || '').split(/\r?\n/).filter(l => !/^\$time=/.test(l.trim()) && !/^\s*$/.test(l));
  const text = lines.join('\n').trim();
  if (looksThin(text)) return { ok: false, empty: true, network, ms, text, error: '抓回来是空的（这个站点的脚本兼容不了）' };
  return { ok: true, network, ms, text, chars: text.length };
}

// 用容器里的浏览器抓一页，返回纯文本。
async function fetchPage(url, opts) {
  const o = opts || {};
  const s = o.settings || {};
  const target = String(url || '').trim();
  if (!/^https?:\/\//i.test(target)) return { ok: false, error: '只支持 http/https 地址' };
  const guard = await checkTarget(target);
  if (!guard.ok) return { ok: false, blocked: true, error: guard.error };
  const st = await status(s);
  if (!st.ok) return { ok: false, error: st.error || '容器后端不可用' };
  if (!st.present && o.allowPull !== false) {
    // 用户拍板的是“首次联网拉取”：开关开着、第一次真要用，才去拉，不随包。
    const en = await ensureImageLazy(s);
    if (!en || !en.ok) {
      return { ok: false, image: st.image, error: '兜底浏览器镜像没准备好：' + String((en && en.error) || '').slice(0, 200) };
    }
    return fetchPage(target, opts);
  }
  if (!st.present) return { ok: false, image: st.image, error: '镜像还没拉取：' + st.image + '（在设置里点“现在拉取”或打开开关后首次使用会自动拉）' };

  // 先用容器网桥（程序自带的那套容器走网桥是通的，正常情况一次就成）。
  // 网桥出不去网的环境再退回宿主网络，两种都试过才算失败。
  // 如果网桥抓回来有内容但太短，说明网是通的、是这个站本身没料，不用再换一遍。
  const sec = timeoutSec(s);
  let last = null;
  for (const network of ['bridge', 'host']) {
    const r = await fetchOnce(s, st.image, target, network, sec);
    if (r.ok) return Object.assign({ image: st.image }, r);
    last = r;
    if (network === 'bridge' && r.empty && r.text) break;
  }
  return Object.assign({ image: st.image }, last || { ok: false, error: '抓取失败' });
}

// 给研究流程用：静态正文太短时再走一遍渲染。
// 返回 ok=false 表示没帮上忙，调用方应当保留原来的结果。
async function rescue(url, currentText, opts) {
  const o = opts || {};
  const s = o.settings || {};
  if (!enabled(s)) return { ok: false, skipped: true, reason: '开关没开' };
  const cur = String(currentText || '').trim();
  if (cur.length >= minChars(s)) return { ok: false, skipped: true, reason: '正文已经够了' };
  const r = await fetchPage(url, { settings: s });
  if (!r.ok) return r;
  // 只有明显更好才替换，避免把原本能读的正文换成更差的。
  if (r.text.length <= cur.length * 1.2) return { ok: false, skipped: true, reason: '渲染结果没比原来更全' };
  return { ok: true, text: r.text, image: r.image, from: cur.length, to: r.text.length };
}

module.exports = {
  DEFAULT_IMAGE, imageRef, pullRef, pullCandidates, enabled, minChars, timeoutSec,
  status, ensureImage, fetchPage, rescue, checkTarget, ipIsPublic,
};
