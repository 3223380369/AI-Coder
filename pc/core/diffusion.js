'use strict';

// 本地扩散后端：直接调用 stable-diffusion.cpp 的 sd.exe。
// 与在线图片服务、Stable Diffusion WebUI 并列，不去假设端口和模型名；
// 运行时目录与模型文件都由用户配置，找不到时明确返回缺失原因。

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const resources = require('./resources');

function appRoot() {
  // __dirname 在源码下是 pc/core，打包后是 resources/app/core（asar 已关闭）。
  // 统一回到应用根，避免开发态误用 Electron 自带的 resources 目录。
  return path.resolve(__dirname, '..');
}

function defaultRuntimeDir() {
  return path.join(appRoot(), 'runtime', 'sd');
}

function resolveExe(settings = {}) {
  const dir = String(settings.imageLocalRuntime || '').trim() || defaultRuntimeDir();
  const candidates = [
    path.join(dir, 'sd.exe'),
    path.join(dir, 'sd-cli.exe'),
    path.join(dir, 'bin', 'sd.exe'),
    path.join(dir, 'bin', 'sd-cli.exe'),
    path.join(dir, 'sd'),
  ];
  for (const p of candidates) {
    try { if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; } catch (_) {}
  }
  return '';
}

function resolveModel(settings = {}) {
  const p = String(settings.imageLocalModel || '').trim();
  if (!p) return '';
  try { return fs.existsSync(p) && fs.statSync(p).isFile() ? p : ''; } catch (_) { return ''; }
}

function resolveOptionalFile(p) {
  const v = String(p || '').trim();
  if (!v) return '';
  try { return fs.existsSync(v) && fs.statSync(v).isFile() ? v : ''; } catch (_) { return ''; }
}

function imageFamily(settings = {}) {
  return String(settings.imageLocalFamily || 'sd15').toLowerCase() === 'z-image' ? 'z-image' : 'sd15';
}

function runtimeFiles(exe) {
  const dir = path.dirname(exe);
  try {
    return fs.readdirSync(dir).filter(f => /\.(dll|so|dylib)$/i.test(f)).map(f => path.join(dir, f));
  } catch (_) { return []; }
}

function status(settings = {}) {
  const exe = resolveExe(settings);
  const model = resolveModel(settings);
  const backend = String(settings.imageLocalBackend || 'auto');
  const family = imageFamily(settings);
  const llm = family === 'z-image' ? resolveOptionalFile(settings.imageLocalLlm) : '';
  const vae = family === 'z-image' ? resolveOptionalFile(settings.imageLocalVae) : '';
  let version = '';
  if (exe) {
    // 版本只在状态接口里读一次文件名/目录名，不在每次生成时再解析。
    try {
      const dir = path.dirname(exe);
      version = path.basename(path.dirname(dir)) + '/' + path.basename(dir);
    } catch (_) {}
  }
  const reason = !exe ? '未找到 sd.exe / sd-cli.exe（可把 stable-diffusion.cpp 运行时放进 runtime/sd，或在设置里指定目录）'
    // 设置里填了路径但文件不在了，不能说成“没选模型”，否则用户会以为设置没生效、反复去选。
    : !model ? (String(settings.imageLocalModel || '').trim()
      ? '模型文件不存在或不可读：' + String(settings.imageLocalModel).trim()
      : '未选择本地扩散模型（.gguf / .safetensors）')
      : family === 'z-image' && !llm ? 'Z-Image 需要文本编码器（Qwen3-4B-Instruct-2507 Q4_K_M.gguf）'
        : family === 'z-image' && !vae ? 'Z-Image 需要 VAE（ae.safetensors）'
          : '';
  return {
    available: Boolean(exe && model && (family !== 'z-image' || (llm && vae))),
    exe,
    model,
    family,
    llm,
    vae,
    runtimeDir: exe ? path.dirname(exe) : (String(settings.imageLocalRuntime || '').trim() || defaultRuntimeDir()),
    backend,
    version,
    files: exe ? runtimeFiles(exe).length : 0,
    reason,
  };
}

function intArg(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

// 视频扩散与图片扩散共用同一个 stable-diffusion.cpp 运行时，但模型、VAE 和
// 文本编码器是独立配置。这样图片模型和视频模型可以同时保留，不互相覆盖。
function videoRuntimeDir(settings = {}) {
  const configured = String(settings.videoLocalRuntime || settings.imageLocalRuntime || '').trim();
  return configured ? path.resolve(configured) : defaultRuntimeDir();
}

function resolveVideoExe(settings = {}) {
  const dir = videoRuntimeDir(settings);
  const candidates = [
    path.join(dir, 'sd-cli.exe'),
    path.join(dir, 'sd.exe'),
    path.join(dir, 'bin', 'sd-cli.exe'),
    path.join(dir, 'bin', 'sd.exe'),
    path.join(dir, 'sd'),
  ];
  for (const p of candidates) {
    try { if (fs.existsSync(p) && fs.statSync(p).isFile()) return p; } catch (_) {}
  }
  return '';
}

function videoFamily(settings = {}) {
  const configured = String(settings.videoLocalFamily || 'auto').toLowerCase();
  if (configured === 'wan' || configured === 'ltx') return configured;
  const name = String(settings.videoLocalModel || '').toLowerCase();
  if (/ltx/.test(name)) return 'ltx';
  if (/wan/.test(name)) return 'wan';
  return 'wan';
}

function videoStatus(settings = {}) {
  const s = settings || {};
  const exe = resolveVideoExe(s);
  const model = resolveOptionalFile(s.videoLocalModel);
  const vae = resolveOptionalFile(s.videoLocalVae);
  const textEncoder = resolveOptionalFile(s.videoLocalTextEncoder || s.videoLocalT5);
  const audioVae = resolveOptionalFile(s.videoLocalAudioVae);
  const family = videoFamily(s);
  let reason = '';
  if (!exe) reason = '未找到 sd-cli.exe / sd.exe（可把 stable-diffusion.cpp 运行时放进 runtime/sd，或在设置里指定目录）';
  else if (!model) reason = '未选择视频扩散模型（Wan/LTX 的 .gguf 或 .safetensors）';
  else if (!vae) reason = '视频扩散需要 VAE 文件（Wan 用 wan_2.1_vae，LTX 用对应 VAE）';
  else if (!textEncoder) reason = family === 'ltx' ? 'LTX 需要 T5 文本编码器' : 'Wan 需要 umT5 文本编码器';
  return {
    available: Boolean(exe && model && vae && textEncoder),
    exe,
    model,
    vae,
    textEncoder,
    audioVae,
    family,
    runtimeDir: exe ? path.dirname(exe) : videoRuntimeDir(s),
    backend: String(s.videoLocalBackend || s.imageLocalBackend || 'auto'),
    reason,
  };
}

function normalizeVideoFrames(n) {
  const raw = Math.max(1, Math.round(Number(n) || 33));
  // Wan/LTX 的视频 VAE 都按 4n+1 帧工作；向上取到最近的合法帧数，避免用户填 30 直接失败。
  return Math.max(1, Math.round((raw - 1) / 4) * 4 + 1);
}

function buildVideoArgs(settings, args, st, outFile) {
  const s = settings || {};
  const width = Math.max(64, intArg(args.width, Number(s.videoLocalWidth) || 832));
  const height = Math.max(64, intArg(args.height, Number(s.videoLocalHeight) || 480));
  const frames = normalizeVideoFrames(args.frames || args.video_frames || s.videoLocalFrames || 33);
  const fps = Math.max(1, intArg(args.fps, Number(s.videoLocalFps) || 16));
  const steps = Math.max(1, intArg(args.steps, 0) || Number(s.videoLocalSteps) || 20);
  const seed = Number.isFinite(Number(args.seed)) ? Number(args.seed) : -1;
  const cfg = Number(args.cfg || s.videoLocalCfg || 0);
  const backend = String(s.videoLocalBackend || s.imageLocalBackend || 'auto').toLowerCase();
  const argv = [
    '-M', 'vid_gen',
    '--diffusion-model', st.model,
    '--vae', st.vae,
    '--t5xxl', st.textEncoder,
    '-p', String(args.prompt || ''),
    '-W', String(width),
    '-H', String(height),
    '--video-frames', String(frames),
    '--fps', String(fps),
    '--steps', String(steps),
    '-s', String(seed),
    '-o', outFile,
  ];
  if (st.family === 'wan') argv.push('--vae-format', 'wan');
  if (st.family === 'ltx' && st.audioVae) argv.push('--audio-vae', st.audioVae);
  const negative = String(args.negative || s.videoLocalNegative || '').trim();
  if (negative) argv.push('-n', negative);
  if (cfg > 0) argv.push('--cfg-scale', String(cfg));
  const threads = Math.max(0, intArg(s.videoLocalThreads, 0));
  if (threads > 0) argv.push('-t', String(threads));
  if (s.videoLocalVaeTiling !== false) argv.push('--vae-tiling');
  if (s.videoLocalTemporalTiling === true) argv.push('--temporal-tiling');
  const offload = s.videoLocalOffload !== false;
  if (offload) argv.push('--offload-to-cpu');
  // 文本编码器通常比显卡大得多；卸载模式下把 te/vae 放 CPU，扩散模型仍按用户选择的后端。
  const map = { vulkan: 'vulkan0', cuda: 'cuda0', hip: 'hip0', rocm: 'hip0', metal: 'metal0' };
  if (backend !== 'auto' && backend !== 'cpu') {
    const dev = map[backend] || backend;
    argv.push('--backend', offload ? 'te=cpu,vae=cpu,diffusion=' + dev : 'diffusion=' + dev);
  } else if (backend === 'cpu') {
    argv.push('--backend', 'cpu');
  } else if (offload) {
    argv.push('--backend', 'te=cpu,vae=cpu');
  }
  return { argv, width, height, frames, fps, steps, seed, family: st.family };
}

function videoTimeoutMs(settings, opts) {
  const explicit = Number((settings || {}).videoLocalTimeoutSec);
  if (Number.isFinite(explicit) && explicit > 0) return explicit * 1000;
  const pixels = Math.max(64, opts.width) * Math.max(64, opts.height);
  const frames = Math.max(1, opts.frames);
  const steps = Math.max(1, opts.steps);
  const threads = Math.max(1, Number((settings || {}).videoLocalThreads) || os.cpus().length || 8);
  // 视频比图片多两个维度：帧数和时序解码。给足余量，不做固定上限。
  const sec = Math.ceil((pixels * frames * steps) / (threads * 900));
  return Math.max(1800, sec) * 1000;
}

function generateVideo(settings, args = {}, ctx = {}) {
  return new Promise((resolve) => {
    const st = videoStatus(settings);
    if (!st.available) return resolve({ ok: false, output: '本地视频扩散不可用：' + st.reason });
    const prompt = String(args.prompt || '').trim();
    if (!prompt) return resolve({ ok: false, output: '视频提示词不能为空' });
    const out = path.resolve(String(args.out || ''));
    if (!out) return resolve({ ok: false, output: '缺少输出路径' });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const plan = buildVideoArgs(settings, args, st, out);
    const timeout = videoTimeoutMs(settings, plan);
    const pathParts = [path.dirname(st.exe)];
    // sd-cli 保存 mp4 时直接找 ffmpeg；不能依赖用户自己把 ffmpeg 加进系统 PATH。
    try { pathParts.push(path.dirname(resources.ffmpegPath(settings))); } catch (_) {}
    pathParts.push(process.env.PATH || '');
    const child = spawn(st.exe, plan.argv, {
      cwd: path.dirname(st.exe),
      windowsHide: true,
      env: Object.assign({}, process.env, { PATH: pathParts.join(';') }),
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timer = null;
    const sig = ctx && ctx.signal;
    const finish = (code, err) => {
      if (settled) return;
      settled = true;
      if (sig) { try { sig.removeEventListener('abort', onAbort); } catch (_) {} }
      if (timer) clearTimeout(timer);
      let size = 0;
      try { size = fs.statSync(out).size; } catch (_) {}
      if (code !== 0 || size < 1024) {
        const detail = (err || stderr || stdout || '').split(/\r?\n/).filter(Boolean).slice(-12).join(' | ').slice(0, 1200);
        return resolve({ ok: false, cancelled: /停止/.test(String(err || '')), output: '本地视频扩散失败（exit ' + code + '，输出 ' + size + ' B）：' + (detail || '无输出') });
      }
      resolve({
        ok: true,
        files: [out],
        output: '本地视频扩散已生成：' + out + '\n引擎：stable-diffusion.cpp · ' + plan.family + '\n'
          + plan.width + '×' + plan.height + '，' + plan.frames + ' 帧，' + plan.fps + ' fps\n大小：' + (size / 1024 / 1024).toFixed(2) + ' MB',
        meta: { engine: 'stable-diffusion.cpp', family: plan.family, width: plan.width, height: plan.height, frames: plan.frames, fps: plan.fps, steps: plan.steps, seed: plan.seed, model: path.basename(st.model), timeoutSec: Math.round(timeout / 1000) },
      });
    };
    const onAbort = () => {
      try { child.kill('SIGKILL'); } catch (_) { try { child.kill(); } catch (_2) {} }
      try { child.stdin && child.stdin.destroy(); } catch (_) {}
      finish(-1, '用户已停止生成');
    };
    if (sig) {
      if (sig.aborted) onAbort();
      else sig.addEventListener('abort', onAbort, { once: true });
    }
    timer = setTimeout(() => {
      try { child.kill(); } catch (_) {}
      finish(-1, '视频扩散超时（' + Math.round(timeout / 1000) + ' 秒）');
    }, timeout);
    child.stdout.on('data', d => { stdout += d.toString(); });
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('error', e => finish(-1, e.message));
    child.on('close', code => finish(code, ''));
  });
}

// 不设固定上限：用户填 0 表示不限；否则按分辨率、步数与线程数给一个足够宽松的默认值。
function timeoutMs(settings, opts) {
  const explicit = Number(settings.imageLocalTimeoutSec);
  if (Number.isFinite(explicit) && explicit > 0) return explicit * 1000;
  const pixels = Math.max(64, opts.width) * Math.max(64, opts.height);
  const steps = Math.max(1, opts.steps);
  const threads = Math.max(1, opts.threads);
  return Math.max(600, Math.round((pixels * steps) / (threads * 650))) * 1000;
}

function generate(settings, args = {}, ctx = {}) {
  return new Promise((resolve) => {
    const st = status(settings);
    if (!st.available) return resolve({ ok: false, output: '本地扩散引擎不可用：' + st.reason });
    const prompt = String(args.prompt || '').trim();
    if (!prompt) return resolve({ ok: false, output: '提示词不能为空' });

    const width = Math.max(64, intArg(args.width, st.family === 'z-image' ? 1024 : 512));
    const height = Math.max(64, intArg(args.height, st.family === 'z-image' ? 1024 : 512));
    const steps = Math.max(1, intArg(args.steps, Number(settings.imageLocalSteps) || (st.family === 'z-image' ? 8 : 20)));
    const threads = Math.max(0, intArg(settings.imageLocalThreads, 0));
    const seed = Number.isFinite(Number(args.seed)) ? Number(args.seed) : -1;
    const out = String(args.out || '').trim();
    const negative = String(args.negative || settings.imageLocalNegative || '').trim();
    const backend = String(settings.imageLocalBackend || 'auto');
    const useVulkan = backend === 'vulkan' || (backend === 'auto' && /vulkan/i.test(path.basename(st.exe)));

    const outFiles = [];
    const count = Math.max(1, intArg(args.count, 1));
    let index = 0;

    const runOne = () => {
      if (index >= count) {
        return resolve({
          ok: outFiles.length > 0,
          files: outFiles,
          output: '本地扩散引擎已生成 ' + outFiles.length + ' 张（stable-diffusion.cpp / ' + (useVulkan ? 'Vulkan' : 'CPU') + '）：\n'
            + outFiles.map(f => f + '（' + (fs.statSync(f).size / 1024).toFixed(1) + ' KB）').join('\n'),
        });
      }
      const ext = path.extname(out) || '.png';
      const stem = out.slice(0, out.length - ext.length);
      const file = index === 0 ? out : stem + '-' + (index + 1) + ext;
      const argv = st.family === 'z-image'
        ? [
          '--diffusion-model', st.model,
          '--llm', st.llm,
          '--vae', st.vae,
          '-p', prompt,
          '-W', String(width),
          '-H', String(height),
          '--steps', String(steps),
          '--cfg-scale', String(Number(settings.imageLocalCfg) > 0 ? Number(settings.imageLocalCfg) : 1.0),
          '-s', String(seed >= 0 ? seed + index : -1),
          '-o', file,
          '--offload-to-cpu',
        ]
        : [
          '-m', st.model,
          '-p', prompt,
          '-W', String(width),
          '-H', String(height),
          '--steps', String(steps),
          '-s', String(seed >= 0 ? seed + index : -1),
          '-o', file,
        ];
      if (negative) argv.push('-n', negative);
      if (threads > 0) argv.push('-t', String(threads));
      if (st.family === 'z-image') {
        // Z-Image 是蒸馏模型，cfg=1、8 步；默认 CPU 卸载以适配小显存。
        argv.push('--diffusion-fa');
        if (useVulkan) argv.push('--backend', 'diffusion=vulkan0');
      } else {
        // 新版 sd.cpp 用 --backend 指定模块设备；旧版参数仍兼容，优先用新写法。
        const backends = [];
        if (settings.imageLocalClipOnCpu !== false) backends.push('te=cpu');
        if (useVulkan) backends.push('diffusion=vulkan0');
        if (backends.length) argv.push('--backend', backends.join(','));
      }
      if (settings.imageLocalVaeTiling !== false) argv.push('--vae-tiling');
      if (settings.imageLocalFlashAttention === true && st.family !== 'z-image') argv.push('--attn-type', 'flash,diffusion=flash');
      if (args.initImage) argv.push('-i', String(args.initImage));
      if (Number(args.strength) > 0) argv.push('--strength', String(args.strength));

      const child = spawn(st.exe, argv, {
        cwd: path.dirname(st.exe),
        windowsHide: true,
        env: Object.assign({}, process.env, { PATH: path.dirname(st.exe) + ';' + (process.env.PATH || '') }),
      });
      let stdout = '';
      let stderr = '';
      let settled = false;
      let timer = null;
      const sig = ctx && ctx.signal;
      // 停止按钮必须真的停掉扩散子进程；只中断对话请求会让 sd-cli 继续跑满 CPU。
      const onAbort = () => {
        try { child.kill('SIGKILL'); } catch (_) { try { child.kill(); } catch (_2) {} }
        try { child.stdin && child.stdin.destroy(); } catch (_) {}
        finish(-1, '用户已停止生成');
      };
      const cleanupSignal = () => { if (sig) { try { sig.removeEventListener('abort', onAbort); } catch (_) {} } };
      const finish = (code, err) => {
        if (settled) return;
        settled = true;
        cleanupSignal();
        if (timer) clearTimeout(timer);
        if (code !== 0 || (!fs.existsSync(file) && !fs.existsSync(file + '.png'))) {
          const detail = (err || stderr || stdout || '').split(/\r?\n/).filter(Boolean).slice(-8).join(' | ').slice(0, 600);
          return resolve({ ok: false, cancelled: code !== 0 && /停止/.test(String(err || '')), output: '本地扩散生成失败（exit ' + code + '）：' + (detail || '无输出') });
        }
        outFiles.push(path.resolve(file));
        index += 1;
        runOne();
      };
      timer = setTimeout(() => {
        try { child.kill(); } catch (_) {}
      }, timeoutMs(settings, { width, height, steps, threads }));
      if (sig) {
        if (sig.aborted) onAbort();
        else sig.addEventListener('abort', onAbort, { once: true });
      }
      child.stdout.on('data', d => { stdout += d.toString(); });
      child.stderr.on('data', d => { stderr += d.toString(); });
      child.on('error', e => finish(-1, e.message));
      child.on('close', code => finish(code, ''));
    };
    runOne();
  });
}

function listModels(dirs) {
  const roots = (Array.isArray(dirs) ? dirs : []).map(x => String(x || '').trim()).filter(Boolean);
  const out = [];
  const seen = new Set();
  const walk = (dir, depth) => {
    if (depth > 3 || out.length >= 200) return;
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const ent of list) {
      if (out.length >= 200) return;
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(p, depth + 1); continue; }
      if (!/\.(gguf|safetensors)$/i.test(ent.name)) continue;
      if (/mmproj|vae|clip|text_encoder|lora|control/i.test(ent.name)) continue;
      let st; try { st = fs.statSync(p); } catch (_) { continue; }
      if (!st.isFile() || st.size < 50 * 1024 * 1024) continue;
      const real = (() => { try { return fs.realpathSync(p); } catch (_) { return p; } })();
      if (seen.has(real)) continue;
      seen.add(real);
      out.push({ path: real, name: path.basename(real), size: st.size });
    }
  };
  roots.forEach(r => walk(r, 0));
  return out.sort((a, b) => b.size - a.size);
}

module.exports = {
  status, generate, resolveExe, resolveModel, defaultRuntimeDir, listModels,
  videoStatus, generateVideo, buildVideoArgs, normalizeVideoFrames, videoFamily, videoRuntimeDir,
};
