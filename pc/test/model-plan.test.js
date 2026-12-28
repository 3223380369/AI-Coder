'use strict';

const assert = require('assert');
const plan = require('../core/model-plan');

function role(p, key) { return p.roles.find(r => r.key === key); }
function check(machine, ram, vram, expect) {
  const p = plan.build({ hardware: { cpu: machine, memGB: ram }, gpu: vram ? { name: machine, vramGB: vram } : null, models: [] });
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.roles.length, 12, machine + ' 应覆盖 12 个角色');
  for (const [key, part] of Object.entries(expect)) {
    const got = role(p, key);
    assert(got, machine + ' 缺角色 ' + key);
    assert(got.label.includes(part), machine + ' / ' + key + ' 期望包含「' + part + '」，实际「' + got.label + '」');
  }
  return p;
}

const cpu16 = check('16GB CPU', 16, 0, {
  main: 'Qwen3.5-9B Q4',
  coder: '复用主模型',
  vision: 'Qwen3.5-9B',
  embedding: 'Qwen3-Embedding-0.6B',
  rerank: 'Qwen3-Reranker-0.6B',
  asr: 'Qwen3-ASR-1.7B',
  tts: 'Qwen3-TTS',
  translate: 'Hy-MT3-7B',
  music: 'Qwen2.5-Omni-3B',
  musicgen: 'ACE-Step 1.5 2B',
  image: 'Z-Image',
  video: 'Wan2.1',
});
assert(cpu16.budgetGB > 8 && cpu16.budgetGB < 10, '16GB 预算应约 8.8GB，实际 ' + cpu16.budgetGB);

const gpu24 = check('24GB GPU', 32, 24, {
  main: 'Qwen4-35B-A3B Q4',
  coder: 'Qwen3.6-27B Q6_K',
  image: 'FLUX.2 klein 9B',
  video: 'Wan2.2 TI2V-5B',
});
assert(gpu24.roles.every(r => r.status !== 'builtin' || r.key === 'tts' || r.key === 'rerank'), '非内置角色不应误标内置');

const gpu80 = check('80GB GPU', 128, 80, {
  main: 'Qwen3.5-397B-A17B Q2',
  coder: 'Qwen3-Coder-Next 80B-A3B Q6',
  video: 'LTX-2.5',
});

const big = check('320GB GPU', 512, 320, {
  main: 'Kimi-K2.5',
  coder: 'Qwen3-Coder-480B-A35B Q4',
  vision: 'Qwen3.5-397B',
  image: 'FLUX.2 dev',
});
assert(big.budgetGB > 500, '320GB 机器预算应超过 500GB，实际 ' + big.budgetGB);

// 纯 CPU 大内存也不能被固定档位卡住：预算够就选更大的模型。
const cpuBig = check('512GB CPU', 512, 0, { main: 'Qwen3.5-397B-A17B Q4', coder: 'Qwen3-Coder-480B-A35B Q4' });
assert(cpuBig.budgetGB > 270 && cpuBig.budgetGB < 290, '纯 CPU 512GB 预算应约 281GB，实际 ' + cpuBig.budgetGB);

// 已安装同族文件要回显，但推荐本身不变。
const installed = plan.build({
  hardware: { memGB: 32 }, gpu: null,
  models: [{ name: 'Qwen3.6-27B-Q4_K_M.gguf', path: 'D:/models/Qwen3.6-27B-Q4_K_M.gguf', size: 1 }],
});
assert.strictEqual(role(installed, 'main').status, 'installed');
assert(role(installed, 'main').found.path.includes('Qwen3.6-27B'));

// 每台机器的下载入口必须存在，不能给空链接。
for (const p of [cpu16, gpu24, gpu80, big, cpuBig]) {
  for (const r of p.roles) {
    if (r.status === 'missing' && r.download) assert(r.downloadUrl, r.key + ' 缺下载链接');
  }
}

console.log('model-plan: 12 角色 × 5 种机器动态搭配通过');
