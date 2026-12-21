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
  if (!b.ok) return { ok: false, code: -1, out: '', err: b.error };
  const r = await run(b.file, b.prefix.concat(args.args || []), timeoutMs || 60000);
  r.prefix = b.prefix;
  r.file = b.file;
  return r;
}

// 镜像在不在。返回 { ok, present, image }
async function status(s) {
  const name = imageRef(s);
  const r = await docker({ settings: s, args: ['image', 'inspect', name] }, 30000);
  if (r.code === -1 && /没有可用的容器后端/.test(r.err || '')) return { ok: false, present: false, image: name, error: r.err.trim() };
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

// 用容器里的浏览器抓一页，返回纯文本。
async function fetchPage(url, opts) {
  const o = opts || {};
  const s = o.settings || {};
  const target = String(url || '').trim();
  if (!/^https?:\/\//i.test(target)) return { ok: false, error: '只支持 http/https 地址' };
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

  const t0 = Date.now();
  const r = await docker({
    settings: s,
    args: ['run', '--rm', '--network', 'bridge', '-e', 'LIGHTPANDA_DISABLE_TELEMETRY=true', st.image,
      'lightpanda', 'fetch', '--dump', 'markdown', target],
  }, timeoutSec(s) * 1000);
  const ms = Date.now() - t0;
  if (!r.ok) {
    return { ok: false, image: st.image, ms, error: '抓取失败：' + String(r.err || r.out || '').trim().split('\n').slice(-3).join(' ').slice(0, 300) };
  }
  // 日志行带 $time=... 前缀，是调试信息，不是页面内容，剔掉再交给模型。
  const lines = String(r.out || '').split(/\r?\n/).filter(l => !/^\$time=/.test(l.trim()) && !/^\s*$/.test(l));
  const text = lines.join('\n').trim();
  if (looksThin(text)) return { ok: false, empty: true, image: st.image, ms, text, error: '抓回来是空的（这个站点的脚本兼容不了）' };
  return { ok: true, image: st.image, ms, text, chars: text.length };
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
  status, ensureImage, fetchPage, rescue,
};
