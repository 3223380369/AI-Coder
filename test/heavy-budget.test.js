'use strict';

const assert = require('assert');
const budget = require('../core/heavy-budget');

const weights = { model: 1.5, vae: 0.25, textEncoder: 3.4, audioVae: 0 };
const cpu = budget.computeVideoBudget({
  weights,
  backend: 'cpu',
  offload: true,
  hasGpu: true,
  gpuFreeGB: 8,
  scale: 1,
});
assert.strictEqual(cpu.gpu, false, 'CPU 后端不能按显存计算');
assert.strictEqual(cpu.vramNeedGB, 0);
assert(cpu.needGB >= 5.15 + 1.4, '内存预算必须包含全部权重和真实工作区');
assert(cpu.detail.includes('按内存运行'));

const gpu = budget.computeVideoBudget({
  weights,
  backend: 'auto',
  offload: true,
  hasGpu: true,
  gpuFreeGB: 8,
  scale: 1,
});
assert.strictEqual(gpu.gpu, true, '显存足够时应按 GPU 计算');
assert(gpu.vramNeedGB > weights.model, '显存预算必须包含扩散模型和工作区');
assert(gpu.needGB < cpu.needGB, '卸载模式下内存只算文本编码器和 VAE');

const smallGpu = budget.computeVideoBudget({
  weights,
  backend: 'auto',
  offload: true,
  hasGpu: true,
  gpuFreeGB: 1,
  scale: 1,
});
assert.strictEqual(smallGpu.gpu, false, '显存放不下扩散模型时不能假装能跑 GPU');
assert.strictEqual(smallGpu.vramUnfit, true, '自动模式显存不够也应标记为需要腾显存');
assert(smallGpu.needGB > gpu.needGB, '显存不够时要按全部权重进内存估算');

const bigger = budget.computeVideoBudget({
  weights,
  backend: 'cpu',
  offload: true,
  hasGpu: false,
  gpuFreeGB: 0,
  scale: 4,
});
assert(bigger.needGB > cpu.needGB, '分辨率或帧数变大时预算必须跟着变大');

assert.strictEqual(budget.normalizeFrames(30), 29, '帧数必须按 4n+1 对齐');
assert.strictEqual(budget.normalizeFrames(33), 33);
assert.strictEqual(budget.normalizeFrames(1), 1);
console.log('heavy-budget tests passed');
