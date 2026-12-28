'use strict';

// 出图尺寸不写死。用户没有指定宽高时，按真实硬件、模型家族和内存预算挑一个
// 能跑完且不浪费的尺寸；目标机越强，自动给的尺寸越大。用户显式填 0 以外的
// 宽高，或关掉“自动分辨率”，就严格按用户的数值走。

const os = require('os');

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const RATIO_WORDS = [
  { re: /竖屏|手机壁纸|手机海报|9\s*[:：]\s*16/i, ratio: 9 / 16, label: '9:16' },
  { re: /横版|横图|横屏|桌面壁纸|宽屏|banner|横幅|16\s*[:：]\s*9/i, ratio: 16 / 9, label: '16:9' },
  { re: /小红书|竖版|竖图|3\s*[:：]\s*4/i, ratio: 3 / 4, label: '3:4' },
  { re: /4\s*[:：]\s*5/i, ratio: 4 / 5, label: '4:5' },
  { re: /2\s*[:：]\s*3/i, ratio: 2 / 3, label: '2:3' },
  { re: /3\s*[:：]\s*2/i, ratio: 3 / 2, label: '3:2' },
  { re: /4\s*[:：]\s*3/i, ratio: 4 / 3, label: '4:3' },
  { re: /方图|正方形|头像|1\s*[:：]\s*1/i, ratio: 1, label: '1:1' },
  { re: /海报|封面/i, ratio: 3 / 4, label: '3:4' },
];

// 从用户原话里识别比例；没有明确线索时返回空，交给设置里的默认比例。
function detectAspect(text) {
  const s = String(text || '');
  const explicit = s.match(/(\d{1,2})\s*[:：x×]\s*(\d{1,2})/);
  if (explicit) {
    const w = Number(explicit[1]);
    const h = Number(explicit[2]);
    if (w > 0 && h > 0 && w <= 32 && h <= 32) return { ratio: w / h, label: w + ':' + h };
  }
  for (const item of RATIO_WORDS) {
    if (item.re.test(s)) return { ratio: item.ratio, label: item.label };
  }
  return null;
}

function aspectValue(aspect) {
  if (aspect && typeof aspect === 'object' && Number(aspect.ratio) > 0) return aspect;
  const s = String(aspect || '').trim();
  if (!s || s === 'auto') return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const r = Number(s);
    return r > 0 ? { ratio: r, label: r.toFixed(2).replace(/0+$/, '').replace(/\.$/, '') } : null;
  }
  const m = s.match(/^(\d{1,2})\s*[:：x×]\s*(\d{1,2})$/);
  if (m && Number(m[1]) > 0 && Number(m[2]) > 0) return { ratio: Number(m[1]) / Number(m[2]), label: m[1] + ':' + m[2] };
  return null;
}

function round8(n) {
  return Math.max(64, Math.round(n / 8) * 8);
}

// 面积不变换算宽高：竖图不会因为宽度不变而变成两倍面积。
function fitAspect(side, aspect) {
  const a = aspectValue(aspect);
  if (!a) return null;
  const area = Math.max(64 * 64, side * side);
  const width = round8(Math.sqrt(area * a.ratio));
  const height = round8(Math.sqrt(area / a.ratio));
  return { width, height, ratio: a.ratio, label: a.label };
}

// 限制最长边时保持比例，不能分别砍宽高。
function clampAspect(width, height, maxSide) {
  const max = Math.max(0, num(maxSide, 0));
  if (!max || (width <= max && height <= max)) return { width: Math.round(width), height: Math.round(height) };
  const k = max / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

function detectHardware(enginePacks) {
  let gpu = null;
  try { gpu = enginePacks && enginePacks.detectGpu ? enginePacks.detectGpu() : null; } catch (_) {}
  const vramMB = Math.max(0, num(gpu && gpu.vramMB, 0));
  const cores = Math.max(1, (os.cpus() || []).length || 1);
  const totalGB = Math.max(0, os.totalmem() / 1024 / 1024 / 1024);
  const freeGB = Math.max(0, os.freemem() / 1024 / 1024 / 1024);
  return {
    gpu: gpu || null,
    vramGB: vramMB / 1024,
    cores,
    totalGB,
    freeGB,
  };
}

// 只按模型原生能力和可用内存分档，不设“最大只许 1024”这种硬上限。
// Z-Image 原生 1024；显存/内存足够时向上取 1280/1536，弱机向下取 768/512。
function choose(settings = {}, opts = {}) {
  const family = String(opts.family || settings.imageLocalFamily || 'sd15').toLowerCase();
  const backend = String(opts.backend || settings.imageLocalBackend || 'auto').toLowerCase();
  const hw = opts.hardware || detectHardware(opts.enginePacks);
  const explicitW = num(opts.width, 0);
  const explicitH = num(opts.height, 0);
  if (explicitW >= 64 && explicitH >= 64) {
    return { width: Math.round(explicitW), height: Math.round(explicitH), auto: false, reason: '工具调用指定尺寸' };
  }
  const fixedW = num(settings.imageLocalWidth, 0);
  const fixedH = num(settings.imageLocalHeight, 0);
  if (settings.imageLocalAutoSize === false && fixedW >= 64 && fixedH >= 64) {
    return { width: Math.round(fixedW), height: Math.round(fixedH), auto: false, reason: '用户关闭自动分辨率，使用固定尺寸' };
  }

  const vram = num(hw.vramGB, 0);
  const cores = Math.max(1, num(hw.cores, 1));
  const total = num(hw.totalGB, 0);
  const gpuUsable = backend !== 'cpu' && vram >= 4;
  let side = 512;
  let reason = '';

  if (family === 'z-image') {
    if (gpuUsable) {
      if (vram >= 80) side = 2048;
      else if (vram >= 24) side = 1536;
      else if (vram >= 16) side = 1280;
      else if (vram >= 10) side = 1024;
      else if (vram >= 6) side = 768;
      else side = 512;
      reason = 'Z-Image · 显存 ' + vram.toFixed(1) + 'GB';
    } else {
      if (cores >= 64 && total >= 128) side = 1280;
      else if (cores >= 32 && total >= 64) side = 1024;
      else if (cores >= 16 && total >= 32) side = 768;
      else side = 512;
      reason = 'Z-Image · CPU ' + cores + ' 线程 / 内存 ' + total.toFixed(0) + 'GB';
    }
  } else {
    // SD1.5 / SDXL 共用这个家族：显存大时给到 1024，弱机回到 512。
    if (gpuUsable) {
      if (vram >= 24) side = 1280;
      else if (vram >= 12) side = 1024;
      else if (vram >= 6) side = 768;
      else side = 512;
      reason = 'SD 家族 · 显存 ' + vram.toFixed(1) + 'GB';
    } else {
      if (cores >= 32 && total >= 64) side = 768;
      else side = 512;
      reason = 'SD 家族 · CPU ' + cores + ' 线程 / 内存 ' + total.toFixed(0) + 'GB';
    }
  }

  const aspect = aspectValue(opts.aspect) || detectAspect(opts.prompt) || aspectValue(settings.imageAspect);
  const fit = aspect ? fitAspect(side, aspect) : null;
  const size = fit ? clampAspect(fit.width, fit.height, settings.imageMaxSide) : clampAspect(side, side, settings.imageMaxSide);
  return {
    width: size.width,
    height: size.height,
    auto: true,
    aspect: aspect ? aspect.label : '1:1',
    reason: reason + (aspect ? ' · ' + aspect.label : ' · 1:1'),
  };
}

module.exports = { choose, detectHardware, detectAspect, aspectValue, fitAspect, clampAspect };
