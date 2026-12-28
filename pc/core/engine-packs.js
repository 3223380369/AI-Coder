'use strict';

/**
 * GPU engine pack 管理。
 *
 * 设计边界：
 * 1) 官方包是“完整 llama.cpp 运行时”，不是只替换一个 DLL；这样 CPU 内置运行时
 *    与 GPU 运行时可以各自独立、可回滚，不会因为版本混搭导致 ABI 崩溃。
 * 2) 下载后必须核对官方 SHA256，解包后必须有 llama/llama-server.exe，才允许激活。
 * 3) 激活只改 settings.runtimeDir 与 gpuBackend，不删除 CPU 内置运行时；停用即回到 CPU。
 * 4) 当前机器没有对应硬件时明确标“硬件不满足”，不假装可运行。
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const https = require('https');
const http = require('http');
const { spawnSync } = require('child_process');

const APP_ROOT = path.join(__dirname, '..');
const PRELOADED_ROOT = path.join(APP_ROOT, 'runtime', 'packs');

function dataRoot() {
  if (process.env.AICODER_PACK_DIR) return path.resolve(process.env.AICODER_PACK_DIR);
  const base = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(base, 'AICoder', 'runtime-packs');
}

const PACKS = [
  {
    id: 'vulkan-b13412',
    backend: 'vulkan',
    label: 'Vulkan · llama.cpp b13412',
    platform: 'win32',
    arch: 'x64',
    runtimeVersion: '1.2.0-dev (build 13412, commit 4fd791031)',
    size: 30859241,
    sha256: '20351AB621622250A772884BD3D160818126B6066F291D1E34183F85267868CC',
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13412/llama-b13412-bin-win-vulkan-x64.zip',
    vendor: 'any',
    minVramMB: 512,
    note: 'NVIDIA / AMD / Intel 均可；按当前显存自动选择卸层数，不写死层数。',
  },
  {
    id: 'cuda-b13412',
    backend: 'cuda',
    label: 'CUDA 12.4 · llama.cpp b13412',
    platform: 'win32',
    arch: 'x64',
    runtimeVersion: '1.2.0-dev (build 13412, commit 4fd791031)',
    size: 390103238,
    sha256: '311390692F604D9B24C07E41C05F6D05ECE6C6C04CAFC3741D4C1A4DC5DFAF45',
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13412/llama-b13412-bin-win-cuda-12.4-x64.zip',
    cudart: {
      size: 391443627,
      sha256: '8C79A9B226DE4B3CACFD1F83D24F962D0773BE79F1E7B75C6AF4DED7E32AE1D6',
      url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13412/cudart-llama-bin-win-cuda-12.4-x64.zip',
    },
    vendor: 'nvidia',
    minVramMB: 2048,
    note: '需要 NVIDIA 驱动支持 CUDA 12.4；安装包不含驱动。',
  },
  {
    id: 'rocm-b13412',
    backend: 'rocm',
    label: 'ROCm 10.0 · llama.cpp b13412',
    platform: 'win32',
    arch: 'x64',
    runtimeVersion: '1.2.0-dev (build 13412, commit 4fd791031)',
    size: 445829142,
    sha256: '941ABCFB42242DEE2CF421465567FE9768EE2E61461B4C08A9404281856F6831',
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13412/llama-b13412-bin-win-rocm-10.0-x64.zip',
    vendor: 'amd',
    minVramMB: 4096,
    note: '仅 AMD ROCm 支持的显卡；安装包不含驱动。',
  },
  {
    id: 'metal-macos',
    backend: 'metal',
    label: 'Metal · macOS 运行时',
    platform: 'darwin',
    arch: 'arm64',
    runtimeVersion: '随 macOS 发行包',
    size: 0,
    sha256: '',
    url: '',
    vendor: 'apple',
    minVramMB: 0,
    note: 'Windows 版不适用；macOS 版由系统 Metal 后端提供，不走 Windows 包管理器。',
  },
];

function platformKey() {
  return process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : process.platform;
}

function archKey() {
  return process.arch === 'x64' ? 'x64' : process.arch === 'arm64' ? 'arm64' : process.arch;
}

function normalize(p) {
  const s = String(p || '').trim();
  if (!s) return '';
  return path.resolve(s).replace(/[\\/]+$/, '').toLowerCase();
}

function mkdir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', d => h.update(d));
    s.on('error', reject);
    s.on('end', () => resolve(h.digest('hex').toUpperCase()));
  });
}

function fileInfo(p) {
  try {
    const st = fs.statSync(p);
    return { exists: st.isFile(), bytes: st.size };
  } catch (_) { return { exists: false, bytes: 0 }; }
}

function fmtBytes(n) {
  n = Number(n) || 0;
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(2) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
  return n + ' B';
}

function installedDirs(id) {
  return [
    path.join(dataRoot(), id),
    path.join(PRELOADED_ROOT, id),
  ];
}

function packDir(id, opts) {
  const o = opts || {};
  if (o.preferPreloaded) {
    const pre = path.join(PRELOADED_ROOT, id);
    if (fs.existsSync(path.join(pre, 'llama', 'llama-server.exe'))) return pre;
  }
  return path.join(dataRoot(), id);
}

function runtimeAt(dir) {
  return path.join(dir, 'llama', 'llama-server.exe');
}

let gpuCache = null;
function physicalGpu() {
  if (gpuCache) return gpuCache;
  const out = { names: [], vendor: '', vramMB: 0 };
  try {
    if (process.platform === 'win32') {
      let txt = '';
      try {
        const r = spawnSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader'], { encoding: 'utf8', timeout: 4000, windowsHide: true });
        if (r.status === 0) txt = String(r.stdout || '');
      } catch (_) {}
      if (!txt) {
        try {
          const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
            '(Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name + "|" + $_.AdapterRAM }) -join "`n"'],
          { encoding: 'utf8', timeout: 6000, windowsHide: true });
          if (r.status === 0) txt = String(r.stdout || '');
        } catch (_) {}
      }
      for (const line of txt.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
        const parts = line.includes('|') ? line.split('|') : line.split(',');
        const name = (parts[0] || '').trim();
        if (!name) continue;
        out.names.push(name);
        const raw = Number(String(parts[1] || '').replace(/[^\d]/g, ''));
        if (raw > 0) {
          const mb = raw >= 1024 * 1024 ? Math.round(raw / 1024 / 1024) : raw;
          if (mb > out.vramMB) out.vramMB = mb;
        }
      }
    } else if (process.platform === 'darwin') {
      const r = spawnSync('system_profiler', ['SPDisplaysDataType'], { encoding: 'utf8', timeout: 6000 });
      const txt = String(r.stdout || '');
      const m = txt.match(/Chipset Model:\s*(.+)/);
      if (m) out.names.push(m[1].trim());
    }
  } catch (_) {}
  const text = out.names.join(' ');
  out.vendor = /nvidia/i.test(text) ? 'nvidia'
    : /amd|radeon/i.test(text) ? 'amd'
      : /intel/i.test(text) ? 'intel'
        : /apple/i.test(text) ? 'apple' : '';
  gpuCache = out;
  return out;
}

function detectGpu() {
  const models = require('./models');
  let backend = { available: false, devices: [] };
  try { backend = models.backendInfo(); } catch (_) {}
  const text = (backend.devices || []).join(' ');
  const phys = physicalGpu();
  let vendor = /nvidia/i.test(text) ? 'nvidia'
    : /amd|radeon/i.test(text) ? 'amd'
      : /intel/i.test(text) ? 'intel'
        : /apple/i.test(text) ? 'apple' : '';
  if (!vendor) vendor = phys.vendor;
  return { backend, vendor, text: text || phys.names.join(' '), vramMB: phys.vramMB, physical: phys.names };
}

function hardwareOk(p, gpu) {
  if (p.platform !== platformKey() || p.arch !== archKey()) return { ok: false, reason: '平台不匹配：需要 ' + p.platform + '/' + p.arch };
  if (p.vendor !== 'any' && !gpu.vendor) return { ok: false, reason: '没有检测到对应 GPU 设备' };
  if (p.vendor !== 'any' && gpu.vendor !== p.vendor) return { ok: false, reason: 'GPU 厂商不匹配：检测到 ' + gpu.vendor + '，需要 ' + p.vendor };
  return { ok: true, reason: '' };
}

function activePackId(settings) {
  const s = settings || {};
  if (s.runtimePackId && PACKS.some(p => p.id === s.runtimePackId)) {
    for (const d of installedDirs(s.runtimePackId)) {
      if (fs.existsSync(runtimeAt(d))) return s.runtimePackId;
    }
    return 'cpu';
  }
  const dir = normalize(s.runtimeDir);
  if (!dir) return 'cpu';
  for (const p of PACKS) {
    for (const d of installedDirs(p.id)) {
      if (normalize(d) === dir) return p.id;
    }
  }
  return 'custom';
}

function readState(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'pack.json'), 'utf8'));
  } catch (_) { return null; }
}

function list(settings) {
  const gpu = detectGpu();
  const active = activePackId(settings);
  const out = PACKS.map(p => {
    let installedPath = '';
    let state = null;
    for (const d of installedDirs(p.id)) {
      if (fs.existsSync(runtimeAt(d))) {
        installedPath = d;
        state = readState(d);
        break;
      }
    }
    const hw = hardwareOk(p, gpu);
    const installed = !!installedPath;
    const activeNow = active === p.id;
    let status = 'not-installed';
    if (installed) status = activeNow ? 'active' : 'installed';
    if (!hw.ok) status = installed ? 'unsupported' : 'unsupported';
    if (!installed && hw.ok) status = 'available';
    const exe = installedPath ? runtimeAt(installedPath) : '';
    const exeInfo = fileInfo(exe);
    return {
      id: p.id, backend: p.backend, label: p.label, platform: p.platform, arch: p.arch,
      runtimeVersion: p.runtimeVersion, vendor: p.vendor, minVramMB: p.minVramMB, note: p.note,
      size: p.size, sizeText: fmtBytes(p.size), sha256: p.sha256,
      url: p.url, installed, active: activeNow, status, installedPath, exe, exeBytes: exeInfo.bytes,
      hardware: hw, downloadAvailable: !!p.url && hw.ok, state,
      zipName: p.url ? path.basename(p.url) : '',
    };
  });
  const cpuPath = path.join(APP_ROOT, 'runtime');
  const cpuLlama = fs.existsSync(path.join(cpuPath, 'llama', 'llama-server.exe'));
  out.unshift({
    id: 'cpu', backend: 'cpu', label: 'CPU · 随包 llama.cpp', platform: platformKey(), arch: archKey(),
    runtimeVersion: '内置构建 1.1.0-dev (commit 59b716523)', vendor: 'any', minVramMB: 0,
    note: '不依赖显卡；可用时仍会自动选择能装下的 CPU 线程和上下文。',
    size: 0, sizeText: '', sha256: '', url: '', installed: cpuLlama, active: active === 'cpu',
    status: cpuLlama ? (active === 'cpu' ? 'active' : 'installed') : 'missing',
    installedPath: cpuPath, exe: path.join(cpuPath, 'llama', 'llama-server.exe'), exeBytes: 0,
    hardware: { ok: true, reason: '' }, downloadAvailable: false, state: null, zipName: '',
  });
  return {
    active,
    dataRoot: dataRoot(),
    gpu: { available: gpu.backend.available, devices: gpu.backend.devices, vendor: gpu.vendor },
    packs: out,
    checkedAt: Date.now(),
  };
}

function request(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const go = (u, redirects) => {
      if (redirects > 6) return reject(new Error('重定向次数过多'));
      const lib = /^https:/i.test(u) ? https : http;
      const req = lib.get(u, { headers: { 'User-Agent': 'AI-Coder/0.3.11', Accept: 'application/octet-stream' } }, res => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, u).toString();
          return go(next, redirects + 1);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error('HTTP ' + res.statusCode + '：' + u));
        }
        const total = Number(res.headers['content-length']) || 0;
        const out = fs.createWriteStream(dest);
        let got = 0, last = 0;
        const h = crypto.createHash('sha256');
        res.on('data', chunk => {
          got += chunk.length;
          h.update(chunk);
          const now = Date.now();
          if (onProgress && (now - last > 500 || got === total)) {
            last = now;
            onProgress({ got, total, percent: total ? Math.round(got / total * 1000) / 10 : 0 });
          }
        });
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve({ got, total, sha256: h.digest('hex').toUpperCase() })));
        out.on('error', reject);
        res.on('error', reject);
      });
      req.on('error', reject);
      req.setTimeout(60000, () => req.destroy(new Error('下载超时')));
    };
    go(url, 0);
  });
}

function unzip(zip, dest) {
  mkdir(dest);
  const attempts = [];
  if (process.platform === 'win32') attempts.push(['tar.exe', ['-xf', zip, '-C', dest]]);
  else attempts.push(['tar', ['-xf', zip, '-C', dest]]);
  for (const [cmd, args] of attempts) {
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 5 * 60 * 1000, windowsHide: true });
    if (r.status === 0) return;
  }
  throw new Error('解压失败：' + (attempts[0] ? attempts[0][0] : 'tar'));
}

function moveIntoRuntime(extractDir) {
  const direct = path.join(extractDir, 'llama', 'llama-server.exe');
  if (fs.existsSync(direct)) return;
  const rootExe = path.join(extractDir, 'llama-server.exe');
  if (fs.existsSync(rootExe)) {
    const target = path.join(extractDir, 'llama');
    mkdir(target);
    for (const name of fs.readdirSync(extractDir)) {
      const src = path.join(extractDir, name);
      if (name === 'llama' || !fs.statSync(src).isFile()) continue;
      fs.renameSync(src, path.join(target, name));
    }
    return;
  }
  // 有些包会多一层 llama-bXXXX 目录。
  for (const name of fs.readdirSync(extractDir)) {
    const sub = path.join(extractDir, name);
    if (!fs.statSync(sub).isDirectory()) continue;
    if (fs.existsSync(path.join(sub, 'llama-server.exe'))) {
      const target = path.join(extractDir, 'llama');
      mkdir(target);
      for (const f of fs.readdirSync(sub)) fs.renameSync(path.join(sub, f), path.join(target, f));
      fs.rmSync(sub, { recursive: true, force: true });
      return;
    }
  }
  throw new Error('压缩包内没有找到 llama-server.exe');
}

function cleanup(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
}

async function install(id, settings, opts) {
  const o = opts || {};
  const p = PACKS.find(x => x.id === id);
  if (!p) throw new Error('未知 GPU 包：' + id);
  const gpu = detectGpu();
  const hw = hardwareOk(p, gpu);
  if (!hw.ok) throw new Error(hw.reason);
  if (!p.url || !p.sha256) throw new Error('该包没有可下载的官方地址/哈希，不能自动安装');
  const base = dataRoot();
  const finalDir = path.join(base, id);
  const tmpDir = path.join(base, '.' + id + '.tmp-' + Date.now());
  const zip = path.join(tmpDir, p.zipName || (id + '.zip'));
  const extract = path.join(tmpDir, 'extract');
  mkdir(tmpDir);
  let ctx = null;
  if (p.cudart) {
    ctx = { got: 0, total: p.cudart.size, percent: 0, file: 'cudart' };
  }
  try {
    if (o.onProgress) o.onProgress({ phase: 'download', percent: 0, got: 0, total: p.size, file: p.zipName });
    const r = await request(p.url, zip, pr => {
      if (o.onProgress) o.onProgress(Object.assign({ phase: 'download', file: p.zipName }, pr));
    });
    if (r.sha256 !== p.sha256.toUpperCase()) throw new Error('SHA256 校验失败：' + r.sha256 + ' != ' + p.sha256);
    if (Number(p.size) > 0 && r.got !== Number(p.size)) throw new Error('文件大小不匹配：' + r.got + ' != ' + p.size);
    if (o.onProgress) o.onProgress({ phase: 'extract', percent: 100, got: r.got, total: r.got, file: p.zipName });
    unzip(zip, extract);
    moveIntoRuntime(extract);
    // CUDA 的 cudart 是第二个包，严格也校验后再解到同一运行时根目录。
    if (p.cudart) {
      const czip = path.join(tmpDir, path.basename(p.cudart.url));
      const cr = await request(p.cudart.url, czip, pr => {
        if (o.onProgress) o.onProgress(Object.assign({ phase: 'download-cudart', file: path.basename(p.cudart.url) }, pr));
      });
      if (cr.sha256 !== p.cudart.sha256.toUpperCase()) throw new Error('CUDA runtime SHA256 校验失败');
      if (o.onProgress) o.onProgress({ phase: 'extract-cudart', percent: 100, got: cr.got, total: cr.got, file: path.basename(p.cudart.url) });
      unzip(czip, extract);
    }
    if (!fs.existsSync(path.join(extract, 'llama', 'llama-server.exe'))) throw new Error('解包后缺少 llama/llama-server.exe');
    cleanup(finalDir);
    fs.renameSync(extract, finalDir);
    const exe = runtimeAt(finalDir);
    const exeSha = await sha256File(exe);
    fs.writeFileSync(path.join(finalDir, 'pack.json'), JSON.stringify({
      id: p.id, backend: p.backend, label: p.label, runtimeVersion: p.runtimeVersion,
      archiveSha256: p.sha256, archiveBytes: p.size, installedAt: new Date().toISOString(),
      exeSha256: exeSha, source: p.url,
    }, null, 2));
    if (o.onProgress) o.onProgress({ phase: 'done', percent: 100, file: p.zipName });
    return { ok: true, pack: p.id, dir: finalDir, exe, sha256: exeSha };
  } finally {
    cleanup(tmpDir);
  }
}

function activate(id, settings) {
  const s = settings || {};
  if (id === 'cpu') {
    return { runtimeDir: '', runtimePackId: 'cpu', gpuBackend: 'cpu' };
  }
  const p = PACKS.find(x => x.id === id);
  if (!p) throw new Error('未知 GPU 包：' + id);
  let dir = '';
  for (const d of installedDirs(p.id)) {
    if (fs.existsSync(runtimeAt(d))) { dir = d; break; }
  }
  if (!dir) throw new Error('包未安装：' + id);
  return { runtimeDir: dir, runtimePackId: p.id, gpuBackend: p.backend };
}

// 安装包升级/换机器后，旧绝对路径会失效。优先按包 ID 找回；再按后端找已安装包；
// 都找不到就明确回到 CPU，避免界面显示 Vulkan 实际却悄悄用 CPU。
function normalizeSettings(settings) {
  const s = Object.assign({}, settings || {});
  const cur = String(s.runtimeDir || '').trim();
  if (cur && fs.existsSync(runtimeAt(cur))) {
    if (!s.runtimePackId || s.runtimePackId === 'cpu') {
      const id = activePackId(s);
      if (id !== 'custom') s.runtimePackId = id;
    }
    return { patch: s.runtimePackId !== (settings || {}).runtimePackId ? { runtimePackId: s.runtimePackId } : null, changed: false };
  }
  const wanted = s.runtimePackId && s.runtimePackId !== 'cpu' ? s.runtimePackId : '';
  const candidates = [wanted, ...PACKS.filter(p => p.id !== 'cpu' && p.backend === s.gpuBackend).map(p => p.id)].filter(Boolean);
  for (const id of candidates) {
    for (const d of installedDirs(id)) {
      if (fs.existsSync(runtimeAt(d))) {
        return { patch: { runtimeDir: d, runtimePackId: id, gpuBackend: PACKS.find(p => p.id === id).backend }, changed: true };
      }
    }
  }
  if (cur || (s.runtimePackId && s.runtimePackId !== 'cpu') || (s.gpuBackend && s.gpuBackend !== 'cpu')) {
    return { patch: { runtimeDir: '', runtimePackId: 'cpu', gpuBackend: 'cpu' }, changed: true };
  }
  return { patch: null, changed: false };
}

function remove(id) {
  if (id === 'cpu') throw new Error('不能删除内置 CPU 运行时');
  const p = PACKS.find(x => x.id === id);
  if (!p) throw new Error('未知 GPU 包：' + id);
  for (const d of installedDirs(p.id)) {
    if (d.toLowerCase().startsWith(dataRoot().toLowerCase())) cleanup(d);
  }
  return { ok: true };
}

module.exports = { PACKS, list, install, activate, remove, activePackId, normalizeSettings, dataRoot, sha256File, fmtBytes, detectGpu };
