'use strict';

// 重工具执行前的内存/显存预演。
// 只按真实文件体积、真实分辨率和真实后端估算，不用图片模型或固定机器档位代替视频模型。
const fs = require('fs');

function fileGB(file) {
  try {
    const st = fs.statSync(String(file || ''));
    return st.isFile() ? st.size / 1073741824 : 0;
  } catch (_) {
    return 0;
  }
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// Wan/LTX 的视频 VAE 都按 4n+1 帧工作。
function normalizeFrames(n) {
  const raw = Math.max(1, Math.round(num(n, 33) || 33));
  return Math.max(1, Math.round((raw - 1) / 4) * 4 + 1);
}

function videoShape(settings, args) {
  const s = settings || {};
  const a = args || {};
  const width = Math.max(64, Math.round(num(a.width, num(s.videoLocalWidth, 832)) || 832));
  const height = Math.max(64, Math.round(num(a.height, num(s.videoLocalHeight, 480)) || 480));
  const frames = normalizeFrames(a.frames || a.video_frames || s.videoLocalFrames || 33);
  const baseW = Math.max(64, Math.round(num(s.videoLocalWidth, 832) || 832));
  const baseH = Math.max(64, Math.round(num(s.videoLocalHeight, 480) || 480));
  const baseFrames = normalizeFrames(s.videoLocalFrames || 33);
  const basePixels = baseW * baseH * baseFrames;
  // 相对用户自己设定的默认负载放大；不是硬上限，也不按本机性能截断。
  const scale = Math.max(1, (width * height * frames) / Math.max(1, basePixels));
  return { width, height, frames, scale };
}

function computeVideoBudget(input) {
  const o = input || {};
  const weights = Object.assign({ model: 0, vae: 0, textEncoder: 0, audioVae: 0 }, o.weights || {});
  const totalWeights = weights.model + weights.vae + weights.textEncoder + weights.audioVae;
  const backend = String(o.backend || 'auto').toLowerCase();
  const offload = o.offload !== false;
  const gpuFreeGB = Math.max(0, num(o.gpuFreeGB, 0));
  const scale = Math.max(1, num(o.scale, 1));

  // 工作区随分辨率、帧数增长；默认负载约 1.5GB，放大后按比例增加，不设上限。
  const workGB = 1.5 + 0.65 * Math.max(0, scale - 1);
  const vramNeedGB = weights.model + 0.75 + 0.5 * Math.max(0, scale - 1);

  // 显式 CPU 一定不用显卡；auto 只有在显卡真实存在且显存放得下扩散模型时才按 GPU 算。
  const explicitGpu = !['cpu', 'auto'].includes(backend);
  const gpuRequested = explicitGpu || (backend === 'auto' && Boolean(o.hasGpu));
  const canUseGpu = backend !== 'cpu' && Boolean(o.hasGpu) && gpuFreeGB > 0 && vramNeedGB <= gpuFreeGB;
  const vramUnfit = gpuRequested && (!canUseGpu || vramNeedGB > gpuFreeGB);
  const ramWeightsGB = canUseGpu && offload ? weights.textEncoder + weights.vae + weights.audioVae : totalWeights;
  const needGB = ramWeightsGB + workGB;

  return {
    needGB,
    vramNeedGB: canUseGpu ? vramNeedGB : 0,
    vramUnfit,
    gpuRequested,
    totalWeightsGB: totalWeights,
    workGB,
    scale,
    backend,
    offload,
    gpu: canUseGpu,
    vramFreeGB: gpuFreeGB,
    detail: '权重 ' + totalWeights.toFixed(2) + 'GB，工作区 ' + workGB.toFixed(2) + 'GB' +
      (canUseGpu ? '，显存约 ' + vramNeedGB.toFixed(2) + 'GB' : '，按内存运行'),
  };
}

function estimateVideoBudget(settings, args, status, hardware) {
  const st = status || require('./diffusion').videoStatus(settings || {});
  if (!st || !st.available) return null;
  const shape = videoShape(settings, args);
  const hw = hardware || {};
  const gpuFreeGB = Math.max(0, num(hw.gpuMem && hw.gpuMem.freeGB, 0));
  return Object.assign(computeVideoBudget({
    weights: {
      model: fileGB(st.model),
      vae: fileGB(st.vae),
      textEncoder: fileGB(st.textEncoder),
      audioVae: fileGB(st.audioVae),
    },
    backend: String((settings || {}).videoLocalBackend || (settings || {}).imageLocalBackend || 'auto'),
    offload: (settings || {}).videoLocalOffload !== false,
    hasGpu: Boolean(hw.gpu && hw.gpu.available),
    gpuFreeGB,
    scale: shape.scale,
  }), shape);
}

module.exports = { fileGB, normalizeFrames, computeVideoBudget, estimateVideoBudget };
