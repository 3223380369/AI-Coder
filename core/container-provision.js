'use strict';

// 换机即用的容器环境自备。
// 目标：把 EXE 拷到一台干净的 Windows 上，不装 Docker Desktop、不装发行版、不联网拉镜像，
// 由应用自己把「WSL 发行版 + 容器引擎 + 基础镜像」准备好。
//
// 唯一绕不过去的一步是 Windows 的两个系统功能（Linux 子系统、虚拟机平台），
// 开了要重启一次；这里会申请管理员权限去开，开完如实告诉用户要重启，重启后继续。

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const text = require('./text');

const WSL = 'C:\\windows\\system32\\wsl.exe';
const DISTRO = 'AICoder-Container';
const IMAGE = 'aicoder/base:22.04';
const ASSETS = [
  { file: 'ubuntu-base-22.04.tar.gz', kind: 'rootfs', desc: '基础系统包' },
  { file: 'docker-static-27.5.1.tgz', kind: 'docker', desc: '容器引擎（免安装）' },
  { file: 'wsl_update_x64.msi', kind: 'kernel', desc: '子系统内核' },
  { file: 'tools', kind: 'toolset', desc: '离线工具包' },
];

// 基础系统自带的命令太少，容器里连 curl、git 都没有，换机后又要联网重装。
// 这里把这批常客的 deb 包随包带上，导入镜像后离线装进去，换机即用。
const TOOL_DEB_DIR = 'tools';
const TOOL_COMMANDS = ['curl', 'wget', 'jq', 'git', 'unzip', 'zip', 'file', 'xz'];

function assetsDir() {
  return path.join(__dirname, '..', 'container');
}

function assetPath(name) {
  return path.join(assetsDir(), name);
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', d => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

// 包里带了什么、是不是完整，先算清楚再动手。
async function assets() {
  const list = [];
  for (const a of ASSETS) {
    const p = assetPath(a.file);
    const row = { file: a.file, desc: a.desc, kind: a.kind, path: p, ok: false, size: 0, sha256: '' };
    if (a.kind === 'toolset') {
      // 目录型资源：看里面有没有 deb 包、一共多大。
      try {
        const names = fs.readdirSync(p).filter(n => n.endsWith('.deb'));
        let total = 0;
        for (const n of names) total += fs.statSync(path.join(p, n)).size;
        row.size = total;
        row.count = names.length;
        row.ok = names.length > 0 && total > 1024 * 1024;
      } catch (_) {}
      list.push(row);
      continue;
    }
    try {
      const st = fs.statSync(p);
      row.size = st.size;
      row.ok = st.size > 1024;
      if (row.ok) row.sha256 = await sha256(p);
    } catch (_) {}
    list.push(row);
  }
  return list;
}

function run(file, args, timeoutMs, opts) {
  const o = opts || {};
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(file, args, { windowsHide: true, cwd: o.cwd, env: Object.assign({}, process.env, { WSL_UTF8: '1' }) });
    } catch (e) {
      return resolve({ ok: false, code: -1, stdout: '', stderr: e.message });
    }
    let out = '';
    let err = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { child.kill('SIGKILL'); } catch (_) {}
      resolve({ ok: false, code: -1, stdout: out, stderr: err + '\n超时', timedOut: true });
    }, timeoutMs || 120000);
    child.stdout.on('data', d => { out += text.decodeChunk(d); });
    child.stderr.on('data', d => { err += text.decodeChunk(d); });
    child.on('error', e => { err += '\n' + e.message; });
    child.on('close', code => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, code, stdout: out, stderr: err });
    });
  });
}

const wsl = (args, timeoutMs) => run(WSL, args, timeoutMs || 120000);

async function listDistros() {
  const r = await wsl(['-l', '-q'], 20000);
  if (!r.ok) return { ok: false, list: [], timedOut: !!r.timedOut, error: (r.stderr || r.stdout || '').trim() };
  const list = String(r.stdout || '').split(/\r?\n/).map(s => s.replace(/\0/g, '').trim()).filter(Boolean);
  return { ok: true, list, error: '' };
}

async function featureReady() {
  if (process.platform !== 'win32') return { ok: false, reason: '只有 Windows 需要准备容器环境' };
  if (!fs.existsSync(WSL)) return { ok: false, reason: '本机没有子系统入口，需要先打开 Windows 的「适用于 Linux 的 Windows 子系统」' };
  const d = await listDistros();
  if (d.ok) return { ok: true, error: '', distros: d.list || [] };
  if (d.timedOut) return { ok: false, timeout: true, reason: '子系统服务没响应（命令二十秒没回），多半是子系统服务卡住了，重启电脑后再试' };
  return { ok: false, reason: '子系统功能还没生效：' + (d.error || '未知原因') };
}

const elevated = code => `try { ${code} } catch { exit 1 }`;

// 需要管理员的操作：开系统功能、装内核。会弹一次系统授权框。
function runElevated(script, timeoutMs) {
  const b64 = Buffer.from(script, 'utf16le').toString('base64');
  const ps = 'powershell.exe';
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', b64];
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(ps, ['-NoProfile', '-Command', "Start-Process -FilePath powershell.exe -Verb RunAs -Wait -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','" + b64 + "'"], { windowsHide: true });
    } catch (e) {
      return resolve({ ok: false, error: e.message });
    }
    const timer = setTimeout(() => { try { child.kill(); } catch (_) {} }, timeoutMs || 300000);
    let err = '';
    child.stderr.on('data', d => { err += text.decodeChunk(d); });
    child.on('error', e => { err += e.message; });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, error: err.trim() });
    });
  });
}

async function enableFeatures() {
  const cmd = [
    "$ErrorActionPreference='Stop'",
    "Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Windows-Subsystem-Linux -All -NoRestart | Out-Null",
    "Enable-WindowsOptionalFeature -Online -FeatureName VirtualMachinePlatform -All -NoRestart | Out-Null",
    "'features-enabled'",
  ].join('; ');
  const r = await runElevated(elevated(cmd), 300000);
  return r.ok ? { ok: true } : { ok: false, error: r.error || '开系统功能失败（可能需要你在弹窗里点“是”）' };
}

async function installKernel() {
  const msi = assetPath('wsl_update_x64.msi');
  if (!fs.existsSync(msi)) return { ok: false, error: '安装包里缺少子系统内核文件' };
  const r = await runElevated(elevated(`Start-Process msiexec.exe -ArgumentList '/i \"${msi}\" /qn /norestart' -Wait`), 240000);
  if (r.ok) return { ok: true };
  // 有些机器不允许静默装，退回按需安装（退出码 1603 视为需要重启后再来）
  return { ok: false, error: r.error || '内核安装没有成功' };
}

function winToWsl(p) {
  const s = path.resolve(p);
  const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(s);
  if (!m) return String(s).replace(/\\/g, '/');
  const rest = m[2].replace(/\\/g, '/');
  return '/mnt/' + m[1].toLowerCase() + (rest ? '/' + rest : '');
}

async function sh(distro, script, timeoutMs) {
  return wsl(['-d', distro, '-u', 'root', '--', 'sh', '-c', script], timeoutMs || 180000);
}

// Windows 往 WSL 传内联命令时，脚本里的 $变量 会被吞掉（实测），所以带变量的脚本一律先落成文件再执行。
let scriptSeq = 0;
async function runScript(distro, content, timeoutMs) {
  const name = 'aicoder-provision-' + process.pid + '-' + (++scriptSeq) + '.sh';
  const file = path.join(os.tmpdir(), name);
  fs.writeFileSync(file, content.replace(/\r\n/g, '\n'), 'utf8');
  try {
    return await wsl(['-d', distro, '-u', 'root', '--', 'sh', winToWsl(file)], timeoutMs || 180000);
  } finally {
    try { fs.unlinkSync(file); } catch (_) {}
  }
}

// 发行版里的准备：把随包的容器引擎放进去、修好域名解析、按需拉守护进程、导入基础镜像。
async function prepareDistro(distro, progress) {
  const dockerTar = winToWsl(assetPath('docker-static-27.5.1.tgz'));
  const rootfs = winToWsl(assetPath('ubuntu-base-22.04.tar.gz'));

  progress && progress('发行版已导入，开始装容器引擎');
  const setup = await runScript(distro, [
    'set -e',
    'mkdir -p /opt/aicoder',
    'tar -xzf ' + dockerTar + ' -C /opt/aicoder',
    'mkdir -p /etc /var/lib/docker /var/run',
    // 发行版里没有 systemd，域名解析文件可能指向桩文件，直接换成真文件
    'rm -f /etc/resolv.conf',
    'printf "nameserver 223.5.5.5\\nnameserver 119.29.29.29\\n" > /etc/resolv.conf',
    'printf "[network]\\ngenerateResolvConf = false\\n" > /etc/wsl.conf',
    'D=/opt/aicoder/docker',
    'for f in docker dockerd containerd ctr runc docker-init docker-proxy containerd-shim-runc-v2; do',
    '  [ -f "$D/$f" ] && cp -f "$D/$f" "/usr/bin/$f" && chmod +x "/usr/bin/$f"',
    'done',
    'ls /usr/bin/dockerd >/dev/null && echo setup-done',
  ].join('\n'), 240000);
  if (!setup.ok || !/setup-done/.test(setup.stdout)) {
    return { ok: false, error: '容器引擎放置失败：' + (setup.stderr || setup.stdout || '').slice(-300) };
  }

  // 发行版本身也要有根证书，否则 docker pull 会报 x509。之前这台机器就是手工补的，
  // 换机器必须自动补，不然联网拉镜像一律失败。
  const toolsWsl = winToWsl(assetPath(TOOL_DEB_DIR));
  const certs = await runScript(distro, [
    'if [ -s /etc/ssl/certs/ca-certificates.crt ]; then echo certs-ok; exit 0; fi',
    'if ls ' + toolsWsl + '/ca-certificates_*.deb >/dev/null 2>&1; then',
    '  dpkg -i ' + toolsWsl + '/ca-certificates_*.deb >/dev/null 2>&1 || true',
    '  dpkg --configure -a >/dev/null 2>&1 || true',
    '  command -v update-ca-certificates >/dev/null 2>&1 && update-ca-certificates >/dev/null 2>&1 || true',
    'fi',
    'test -s /etc/ssl/certs/ca-certificates.crt && echo certs-ok || echo certs-missing',
  ].join('\n'), 180000);
  if (!/certs-ok/.test(certs.stdout || '')) {
    progress && progress('根证书没装好：容器能跑，但联网拉镜像会失败');
  } else {
    progress && progress('根证书就绪');
  }

  progress && progress('容器引擎已就位，启动守护进程');
  const start = await runScript(distro, [
    'mkdir -p /var/log',
    // 已经在跑就直接过，不要多拉一个
    'if docker info >/dev/null 2>&1; then echo daemon-ready; exit 0; fi',
    'pkill -x dockerd 2>/dev/null',
    'i=0',
    'while pgrep -x dockerd >/dev/null 2>&1; do',
    '  i=$((i+1))',
    '  [ $i -ge 15 ] && pkill -9 -x dockerd',
    '  sleep 1',
    '  [ $i -ge 20 ] && break',
    'done',
    // 上一个进程留下的 pid 文件会让新进程直接退出
    'rm -f /var/run/docker.pid',
    'if iptables -t nat -L -n >/dev/null 2>&1; then ARGS=""; else ARGS="--iptables=false --ip6tables=false --bridge=none"; fi',
    'nohup dockerd $ARGS >/var/log/dockerd.log 2>&1 &',
    'i=0',
    'while [ $i -lt 30 ]; do',
    '  sleep 2',
    '  i=$((i+1))',
    '  if docker info >/dev/null 2>&1; then echo daemon-ready; exit 0; fi',
    'done',
    'echo daemon-failed',
    'tail -8 /var/log/dockerd.log',
  ].join('\n'), 240000);
  if (!/daemon-ready/.test(start.stdout || '')) {
    return { ok: false, error: '容器守护进程没起来：' + (start.stdout || start.stderr || '').slice(-400) };
  }

  progress && progress('导入基础镜像');
  const imp = await runScript(distro, [
    'if ! docker image inspect ' + IMAGE + ' >/dev/null 2>&1; then',
    '  docker import ' + rootfs + ' ' + IMAGE,
    'fi',
    'docker image inspect ' + IMAGE + ' >/dev/null 2>&1 && echo image-ready',
  ].join('\n'), 300000);
  if (!/image-ready/.test(imp.stdout || '')) {
    return { ok: false, error: '基础镜像导入失败：' + (imp.stderr || imp.stdout || '').slice(-300) };
  }

  progress && progress('检查容器里的常备工具');
  let toolset = { ok: true, installed: [] };
  try { toolset = await ensureImageTools(distro, progress); } catch (e) { toolset = { ok: false, error: (e && e.message) || String(e) }; }
  if (!toolset.ok) {
    // 工具没装全不致命：容器还能跑，只是缺命令时会回落本机。如实往上带。
    progress && progress('离线工具没装全：' + (toolset.error || '未知原因'));
  }
  return { ok: true, toolset };
}

// 基础系统精简过头：连 curl、git 都没有。项目里随包带了这批 deb，
// 导入镜像后离线装进去，换机器就不用再联网补。装完清掉包列表缓存，别让镜像虚胖。
async function ensureImageTools(distro, progress) {
  const dir = assetPath(TOOL_DEB_DIR);
  let debs = [];
  try { debs = fs.readdirSync(dir).filter(n => n.endsWith('.deb')); } catch (_) {}
  if (!debs.length) return { ok: true, skipped: true, installed: [], reason: '项目里没有随包离线工具' };

  const probe = 'docker run --rm --network none ' + IMAGE + ' sh -c \''
    + TOOL_COMMANDS.map(t => 'command -v ' + t + ' >/dev/null 2>&1 || echo MISS:' + t).join('; ')
    + '; test -s /etc/ssl/certs/ca-certificates.crt || echo MISS:证书\'';
  const before = await runScript(distro, probe, 240000);
  if (!/MISS:/.test(before.stdout || '')) return { ok: true, already: true, installed: [] };
  const missing = (String(before.stdout || '').match(/MISS:[^\s]+/g) || []).map(x => x.slice(5));

  progress && progress('容器里缺 ' + missing.join('、') + '，用随包离线包装上');
  const hostDir = winToWsl(dir);
  const r = await runScript(distro, [
    'set -e',
    'C=$(docker create ' + IMAGE + ' sleep 900)',
    'docker cp "' + hostDir + '/." $C:/tmp/aicoder-debs',
    'docker start $C >/dev/null',
    // dpkg 一次可能因依赖顺序失败，跑两遍再收尾
    'docker exec $C sh -c "dpkg -i /tmp/aicoder-debs/*.deb >/dev/null 2>&1 || true; dpkg -i /tmp/aicoder-debs/*.deb >/dev/null 2>&1 || true; dpkg --configure -a >/dev/null 2>&1 || true; rm -rf /tmp/aicoder-debs /var/lib/apt/lists/* /var/cache/apt/* /usr/share/doc/* /usr/share/man/*"',
    'docker commit $C ' + IMAGE + ' >/dev/null',
    'docker rm -f $C >/dev/null',
    probe,
  ].join('\n'), 900000);
  const still = (String(r.stdout || '').match(/MISS:[^\s]+/g) || []).map(x => x.slice(5));
  if (still.length) return { ok: false, error: '随包离线工具没装全，仍缺：' + still.join('、'), installed: missing };
  return { ok: true, installed: missing };
}

// 一次完整的准备流程。progress 用来给界面推进度。
async function provision(opts) {
  const o = opts || {};
  const say = (msg) => { try { o.onProgress && o.onProgress(msg); } catch (_) {} };
  if (process.platform !== 'win32') return { ok: false, error: '这套准备只针对 Windows' };

  const list = await assets();
  const missing = list.filter(a => !a.ok);
  say('检查随包资源：' + (missing.length ? '缺 ' + missing.map(a => a.desc).join('、') : '四件齐全'));

  const feat = await featureReady();
  if (!feat.ok) {
    // 命令二十秒没回，说明子系统服务自己卡住了，这时候去开系统功能是白弹窗，先让人重启。
    if (feat.timeout) return { ok: false, needReboot: true, error: feat.reason };
    say('系统功能还没开，申请管理员权限去开（会弹一次授权框）');
    const en = await enableFeatures();
    if (!en.ok) return { ok: false, needAdmin: true, needReboot: false, error: en.error };
    return { ok: false, needReboot: true, error: '系统功能已开启，需要重启电脑一次，重启后再点一次这个按钮' };
  }

  const distros = await listDistros();
  let distro = DISTRO;
  if (!distros.list.includes(distro)) {
    if (missing.some(a => a.kind === 'rootfs')) return { ok: false, error: '安装包不完整，缺少基础系统包，无法自备' };
    const rootDir = path.join(os.homedir(), '.aicoder', 'wsl', distro);
    fs.mkdirSync(rootDir, { recursive: true });
    say('导入发行版到 ' + rootDir);
    const doImport = () => wsl(['--import', distro, rootDir, assetPath('ubuntu-base-22.04.tar.gz'), '--version', '2'], 600000);
    let imp = await doImport();
    if (!imp.ok && /内核|kernel|WSL 2/i.test((imp.stderr || '') + (imp.stdout || ''))) {
      say('本机缺子系统内核，先装内核（会弹一次授权框）');
      const k = await installKernel();
      if (!k.ok) say('内核安装没成功，继续试导入');
      imp = await doImport();
    }
    if (!imp.ok) {
      return { ok: false, error: '发行版导入失败：' + (imp.stderr || imp.stdout || '').slice(-300) };
    }
  } else {
    say('已经装过发行版 ' + distro);
  }

  if (missing.some(a => a.kind === 'docker')) return { ok: false, error: '安装包不完整，缺少容器引擎文件，无法自备' };
  const prep = await prepareDistro(distro, say);
  if (!prep.ok) return { ok: false, error: prep.error };

  say('准备工作完成，可以用容器执行了');
  return { ok: true, distro, image: IMAGE, backend: 'wsl-docker:' + distro, toolset: prep.toolset };
}

// 只读状态：给界面显示“还差什么”
async function status() {
  const list = await assets();
  const feat = await featureReady();
  const d = feat.ok ? await listDistros() : { list: [] };
  const hasDistro = (d.list || []).includes(DISTRO);
  let daemon = false;
  let image = false;
  if (hasDistro) {
    const v = await wsl(['-d', DISTRO, '-u', 'root', '--', 'docker', 'version', '--format', '{{.Server.Version}}'], 20000);
    daemon = v.ok && !!v.stdout;
    if (daemon) {
      const im = await wsl(['-d', DISTRO, '-u', 'root', '--', 'docker', 'image', 'inspect', IMAGE], 20000);
      image = im.ok;
    }
  }
  return {
    ok: daemon && image,
    assets: list.map(a => ({ file: a.file, desc: a.desc, ok: a.ok, size: a.size, sha256: a.sha256 })),
    assetsReady: list.every(a => a.ok),
    windowsFeature: feat,
    distro: DISTRO,
    distroInstalled: hasDistro,
    daemon,
    image,
    imageName: IMAGE,
  };
}

module.exports = { assets, status, provision, listDistros, featureReady, assetsDir, DISTRO, IMAGE, winToWsl };
