'use strict';

/**
 * 容器级隔离执行（可选）。
 *
 * 本机装了 Docker 或 Podman 并已准备好镜像时，命令可以放到容器里跑：
 * 只挂载工作区、默认不联网、跑完即删。没装或镜像没准备好时，如实说明不可用，
 * 由调用方退回带路径锁和命令过滤的普通执行，不会假装已经隔离。
 *
 * 这里不拉镜像：镜像属于用户机器上的既有资源，是否允许联网拉取由用户决定。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const text = require('./text');
const winproc = require('./winproc');

const CANDIDATES = ['docker', 'podman'];
// 应用自带的容器发行版：换机后不用装 Docker，优先用它
const BUNDLED_DISTRO = 'AICoder-Container';
const detectCache = new Map();
const DETECT_TTL_MS = 60 * 1000;

function exec(file, args, timeoutMs) {
  return new Promise(resolve => {
    let done = false;
    const child = execFile(file, args, { timeout: Math.max(1000, timeoutMs || 6000), windowsHide: true }, (err, stdout, stderr) => {
      if (done) return;
      done = true;
      resolve({ ok: !err, stdout: String(stdout || '').trim(), stderr: String(stderr || err && err.message || '').trim() });
    });
    child.on('error', e => {
      if (done) return;
      done = true;
      resolve({ ok: false, stdout: '', stderr: e.message });
    });
  });
}

// 探测单个后端：二进制在不在、守护进程能不能应答
async function probe(name) {
  const cli = await exec(name, ['--version'], 5000);
  if (!cli.ok) return { name, installed: false, ready: false, version: '', error: '没找到 ' + name };
  const info = await exec(name, ['version', '--format', '{{.Server.Version}}'], 6000);
  if (!info.ok) {
    return { name, installed: true, ready: false, version: cli.stdout.split('\n')[0], error: '守护进程没有应答：' + (info.stderr || '').slice(0, 200) };
  }
  return { name, installed: true, ready: true, version: cli.stdout.split('\n')[0], server: info.stdout, error: '' };
}

// Windows 上没有 Docker Desktop 时，常见做法是 WSL2 里装 docker 引擎。
// 这条路不需要额外的 Windows 客户端：命令直接交给 WSL 里的 docker 跑，
// 工作区路径翻译成 /mnt/<盘符>/...，容器里仍然是 /ws。
const WSL_EXE = 'C:\\windows\\system32\\wsl.exe';

function wslReady() {
  try { return process.platform === 'win32' && fs.existsSync(WSL_EXE); } catch (_) { return false; }
}

async function wslDistros() {
  if (!wslReady()) return [];
  const r = await exec(WSL_EXE, ['-l', '-q'], 6000);
  if (!r.ok) return [];
  return String(r.stdout || '').split(/\r?\n/).map(s => s.replace(/\0/g, '').trim()).filter(Boolean);
}

function wslDocker(distro, args, timeoutMs) {
  return exec(WSL_EXE, ['-d', distro, '-u', 'root', '--', 'docker'].concat(args), timeoutMs);
}

// 在子系统里跑任意命令（给修复工具和装包用，不走容器）。
function wslExec(distro, args, timeoutMs) {
  return exec(WSL_EXE, ['-d', distro, '-u', 'root', '--'].concat(args), timeoutMs);
}

// WSL 里没有 systemd 时 docker 守护进程不会自己起来，探测时顺手拉一次。
async function ensureDockerd(distro) {
  const cmd = 'pgrep -x dockerd >/dev/null 2>&1 || (nohup dockerd >/var/log/dockerd.log 2>&1 & sleep 3)';
  await exec(WSL_EXE, ['-d', distro, '-u', 'root', '--', 'sh', '-lc', cmd], 15000);
}

// 自愈：容器跑不起来时，把最常见的几处缺件补上。
// 只动本项目自带的发行版，不碰用户自己的子系统。
// 检查顺序：防火墙工具在不在 → 后端是否兼容 → 容器解析地址 → 守护进程能不能应答。
async function repairWsl(distro) {
  const steps = [];
  // 先花几秒确认这台机器上到底有没有这个发行版。
  // 没有就直接说清楚，不要每一步都等到超时，用户会以为程序卡死了。
  let names = [];
  try {
    const list = await exec(WSL_EXE, ['-l', '-q'], 8000);
    names = String(list.stdout || '').replace(/\0/g, '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  } catch (e) {
    names = [];
  }
  const wanted = String(distro || '').trim().toLowerCase();
  if (!names.some(n => n.toLowerCase() === wanted)) {
    steps.push({
      step: '查找容器发行版「' + distro + '」',
      ok: false,
      out: names.length ? '本机只有：' + names.join('、') : '本机没有安装任何 WSL 发行版',
    });
    return { ok: false, distro, steps, missing: true };
  }
  const sh = async (label, cmd, timeoutMs) => {
    const r = await exec(WSL_EXE, ['-d', distro, '-u', 'root', '--exec', '/bin/bash', '-c', cmd], timeoutMs || 20000);
    steps.push({ step: label, ok: !!r.ok, out: String(r.stdout || r.stderr || '').trim().slice(0, 240) });
    return r;
  };
  const has = await sh('检查防火墙工具', 'command -v iptables >/dev/null && echo YES || echo NO');
  if (!/YES/.test(has.stdout)) {
    await sh('安装防火墙工具', 'DEBIAN_FRONTEND=noninteractive apt-get update -qq >/dev/null 2>&1; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq iptables >/dev/null 2>&1; command -v iptables >/dev/null && echo YES || echo NO', 240000);
  }
  const ver = await sh('检查防火墙后端', 'iptables --version 2>/dev/null || echo MISSING');
  if (!/legacy/i.test(ver.stdout) && /v1\./.test(ver.stdout)) {
    await sh('切换到兼容后端', 'update-alternatives --set iptables /usr/sbin/iptables-legacy >/dev/null 2>&1; update-alternatives --set ip6tables /usr/sbin/ip6tables-legacy >/dev/null 2>&1; iptables --version');
  }
  const dns = await sh('检查容器解析配置', 'test -f /etc/docker/daemon.json && echo YES || echo NO');
  if (!/YES/.test(dns.stdout)) {
    await sh('写入容器解析配置', 'mkdir -p /etc/docker && printf \'{\\n  "dns": ["223.5.5.5", "119.29.29.29"]\\n}\\n\' > /etc/docker/daemon.json && echo WRITTEN');
  }
  await ensureDockerd(distro);
  const ready = await wslDocker(distro, ['version', '--format', '{{.Server.Version}}'], 15000);
  steps.push({ step: '守护进程应答', ok: !!ready.ok, out: String(ready.stdout || ready.stderr || '').slice(0, 240) });
  return { ok: !!ready.ok, distro, steps };
}

async function probeWsl(distro) {
  const cli = await wslDocker(distro, ['--version'], 8000);
  if (!cli.ok) {
    return { name: 'wsl-docker', distro, installed: false, ready: false, version: '', error: 'WSL「' + distro + '」里没有 docker' };
  }
  const one = await wslDocker(distro, ['version', '--format', '{{.Server.Version}}'], 8000);
  if (one.ok && one.stdout) {
    return { name: 'wsl-docker', distro, installed: true, ready: true, version: cli.stdout.split('\n')[0], server: one.stdout, error: '' };
  }
  await ensureDockerd(distro);
  const two = await wslDocker(distro, ['version', '--format', '{{.Server.Version}}'], 10000);
  if (two.ok && two.stdout) {
    return { name: 'wsl-docker', distro, installed: true, ready: true, version: cli.stdout.split('\n')[0], server: two.stdout, error: '' };
  }
  // 自带发行版：守护进程起不来时自愈一次，把缺件补齐再试。
  if (String(distro).toLowerCase() === BUNDLED_DISTRO.toLowerCase()) {
    try {
      const rep = await repairWsl(distro);
      if (rep.ok) {
        return {
          name: 'wsl-docker', distro, installed: true, ready: true,
          version: cli.stdout.split('\n')[0], server: '', error: '',
          repaired: rep.steps.filter(x => x.ok).map(x => x.step),
        };
      }
      return {
        name: 'wsl-docker', distro, installed: true, ready: false,
        version: cli.stdout.split('\n')[0],
        error: '守护进程起不来，自愈没成功：' + rep.steps.map(x => x.step + (x.ok ? '✓' : '✗')).join(' / '),
        repair: rep.steps,
      };
    } catch (_) {}
  }
  return {
    name: 'wsl-docker', distro, installed: true, ready: false,
    version: cli.stdout.split('\n')[0],
    error: 'WSL「' + distro + '」里的 docker 守护进程没有应答：' + String(two.stderr || two.stdout || '').slice(0, 200),
  };
}

// 只在 Windows 侧、且没找到能用的原生后端时才去看 WSL，避免平白多花一秒。
async function detectWslBackends() {
  const list = [];
  for (const distro of await wslDistros()) {
    list.push(await probeWsl(distro));
  }
  return list;
}

async function detect(force) {
  const key = 'all';
  const hit = detectCache.get(key);
  if (!force && hit && Date.now() - hit.at < DETECT_TTL_MS) return hit.value;
  const list = [];
  for (const name of CANDIDATES) list.push(await probe(name));
  if (process.platform === 'win32' && !list.some(b => b.ready)) {
    list.push(...await detectWslBackends());
  }
  // WSL 本身不是容器隔离；只有它里面真跑起 docker，才作为后端算数。
  let wsl = { installed: false, distros: [] };
  try {
    if (wslReady()) {
      const distros = await wslDistros();
      wsl = { installed: true, distros };
    }
  } catch (_) {}
  const value = { backends: list, wsl, at: Date.now() };
  detectCache.set(key, { at: Date.now(), value });
  return value;
}

// 把 Windows 路径翻成 WSL 里的挂载路径：D:\a\b -> /mnt/d/a/b
function winPathToWsl(p) {
  const s = path.resolve(p);
  const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(s);
  if (!m) return String(s).replace(/\\/g, '/');
  const rest = m[2].replace(/\\/g, '/');
  return '/mnt/' + m[1].toLowerCase() + (rest ? '/' + rest : '');
}

async function imageReady(backend, image) {
  if (!image) return { ok: false, error: '没有配置容器镜像' };
  const spec = typeof backend === 'string' ? { name: backend } : (backend || {});
  const r = spec.name === 'wsl-docker'
    ? await wslDocker(spec.distro, ['image', 'inspect', image], 12000)
    : await exec(spec.name, ['image', 'inspect', image], 8000);
  if (r.ok) return { ok: true };
  return { ok: false, error: '本机没有镜像「' + image + '」，需要先自行准备好（这里不会自动联网拉取）' };
}

function winToMount(p, workspace) {
  const rel = path.relative(workspace, p).replace(/\\/g, '/');
  if (!rel || rel === '.') return '/ws';
  if (rel.startsWith('..')) return '/ws';
  return '/ws/' + rel;
}

async function plan(settings) {
  const s = settings || {};
  const want = String(s.sandboxContainerBackend || 'auto').toLowerCase();
  if (want === 'off' || want === 'none' || s.sandboxContainer === false) {
    return { use: false, reason: '设置里关闭了容器执行' };
  }
  const image = String(s.sandboxContainerImage || '').trim();
  const found = await detect(false);
  const ready = found.backends.filter(b => b.ready);
  if (!ready.length) {
    const installed = found.backends.filter(b => b.installed).map(b => b.name);
    return {
      use: false,
      reason: installed.length
        ? '装了 ' + installed.join('/') + '，但守护进程没应答'
        : '本机没有 Docker 或 Podman',
      backends: found.backends,
    };
  }
  // 选后端时把「WSL 里的 docker」也当成 docker 的一种；明确指定 wsl-docker 时只认它。
  const wantDistro = want.includes(':') ? want.split(':')[1] : '';
  const wslReady = ready.filter(b => b.name === 'wsl-docker');
  const bundled = wslReady.find(b => String(b.distro || '').toLowerCase() === BUNDLED_DISTRO.toLowerCase());
  const pickWsl = () => {
    if (wantDistro) {
      return wslReady.find(b => String(b.distro || '').toLowerCase() === wantDistro.toLowerCase()) || null;
    }
    return bundled || wslReady[0];
  };
  const picked = want.indexOf('wsl-docker') === 0
    ? pickWsl()
    : want === 'docker'
      ? (ready.find(b => b.name === 'docker') || pickWsl())
      : want === 'podman'
        ? ready.find(b => b.name === 'podman')
        : (ready.find(b => b.name === 'docker') || bundled || ready[0]);
  if (!picked) return { use: false, reason: '设置指定的 ' + want + ' 当前不可用', backends: found.backends };
  const label = picked.name === 'wsl-docker' ? 'wsl-docker:' + picked.distro : picked.name;
  if (!image) return { use: false, reason: '已检测到 ' + label + '，但没有配置容器镜像', backends: found.backends, backend: label };
  const img = await imageReady(picked, image);
  if (!img.ok) return { use: false, reason: img.error, backends: found.backends, backend: label, image };
  return { use: true, backend: label, spec: picked, image, network: s.sandboxContainerNetwork === true };
}

function auditDeps() {
  // 延迟 require，避免和 sandbox 形成加载环
  return require('./store');
}

async function run(command, opts) {
  const o = opts || {};
  const p = o.plan || await plan(o.settings);
  if (!p.use) return { ok: false, code: -1, error: p.reason || '容器不可用', container: p };
  const workspace = path.resolve(o.workspace);
  const cwd = o.cwd && fs.existsSync(o.cwd) ? o.cwd : workspace;
  const seconds = Math.max(1, Number(o.timeout) || 120);
  const cap = (() => {
    const n = Number(o.settings && o.settings.toolOutputCap);
    return n > 0 ? n : 0;
  })();
  const net = p.network ? 'bridge' : 'none';
  const spec = p.spec || { name: p.backend };
  const isWsl = spec.name === 'wsl-docker';
  const mountSource = isWsl ? winPathToWsl(workspace) : workspace;
  const args = [
    'run', '--rm', '-i',
    '--network', net,
    '-v', mountSource + ':/ws',
    '-w', winToMount(cwd, workspace),
  ];
  if (!isWsl && process.platform !== 'win32') {
    try { args.push('--user', String(os.userInfo().uid) + ':' + String(os.userInfo().gid)); } catch (_) {}
  }
  const extra = String((o.settings && o.settings.sandboxContainerArgs) || '').trim();
  if (extra) args.push(...extra.split(/\s+/).filter(Boolean));
  // 已经补齐并登记过的 Linux 运行时目录挂进容器，并把它们的 bin 放到 PATH 最前面：
  // 镜像里没有 python/node 时也能直接跑，不必重建镜像。
  // 注意：这里只能用字面量 PATH，不能写 $PATH —— 经 wsl.exe 传参时 $PATH 会被
  // WSL 提前展开成含 “Program Files (x86)” 的 Windows 路径，直接把命令行拆坏。
  const BASE_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
  let rtPrefix = '';
  try {
    for (const b of require('./runtimes').binDirs(o.settings, 'linux')) {
      const hostDir = isWsl ? winPathToWsl(b.path) : b.path;
      args.push('-v', hostDir + ':/rt/' + b.name + ':ro');
      rtPrefix += '/rt/' + b.name + ':';
    }
  } catch (_) {}
  const finalCommand = rtPrefix ? 'export PATH=' + rtPrefix + BASE_PATH + '; ' + command : command;
  if (rtPrefix) args.push('-e', 'PATH=' + rtPrefix + BASE_PATH);
  args.push(p.image, 'sh', '-lc', String(finalCommand));
  const spawned = isWsl
    ? { file: WSL_EXE, args: ['-d', spec.distro, '-u', 'root', '--', 'docker'].concat(args) }
    : { file: spec.name, args };

  const started = Date.now();
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(spawned.file, spawned.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: winproc.ensureWindowsEnv(Object.assign({}, process.env)) });
    } catch (e) {
      return resolve({ ok: false, code: -1, error: e.message, container: p });
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let truncated = false;
    const append = (cur, chunk) => {
      const next = cur + chunk;
      if (!cap) return next;
      if (next.length > cap) { truncated = true; return next.slice(-cap); }
      return next;
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try { winproc.killTree(child.pid); } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} }
    }, seconds * 1000);
    child.stdout.on('data', d => { stdout = append(stdout, text.decodeChunk(d)); });
    child.stderr.on('data', d => { stderr = append(stderr, text.decodeChunk(d)); });
    child.on('error', e => { stderr += '\n' + e.message; });
    child.on('close', code => {
      clearTimeout(timer);
      const durationMs = Date.now() - started;
      try {
        const store = auditDeps();
        const dir = path.join(store.dirs().data, 'sandbox');
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, 'runs.jsonl'), JSON.stringify({
          at: new Date().toISOString(), tool: o.tool || 'sandbox', mode: 'container',
          backend: p.backend, image: p.image, network: p.network ? 'bridge' : 'none',
          cwd, command: String(command).slice(0, 4000), ok: !timedOut && code === 0, code, timedOut, durationMs,
        }) + '\n', 'utf8');
      } catch (_) {}
      resolve({
        ok: !timedOut && code === 0,
        code, timedOut, truncated, durationMs, cwd,
        command: String(command), stdout, stderr,
        output: [stdout.trim(), stderr.trim()].filter(Boolean).join('\n'),
        mode: 'container', backend: p.backend, image: p.image,
      });
    });
  });
}

module.exports = { detect, plan, run, probe, imageReady, winToMount, winPathToWsl, repairWsl, wslExec, CANDIDATES };
