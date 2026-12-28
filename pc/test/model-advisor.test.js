'use strict';
const a = require('../core/model-advisor');
const hw = { cpu: 'i5-11400F', memGB: 15.9, freeGB: 7.4 };
const fourB = { name: 'Qwen3.5-4B.Q8_0.gguf', path: 'D:/m/qwen3.5-4b.gguf', size: 4.7 * 1024 ** 3 };
const mm4b = { name: 'mmproj-qwen3.5-4b-f16.gguf', path: 'D:/m/mmproj4.gguf', size: 0.5 * 1024 ** 3, mmproj: true };
const embed = { name: 'Qwen3-Embedding-0.6B-Q8_0.gguf', path: 'D:/m/embed.gguf', size: 0.6 * 1024 ** 3 };
const nineB = { name: 'Qwen3.5-9B-Q4_K_M.gguf', path: 'D:/m/9b.gguf', size: 5.6 * 1024 ** 3 };
const mm9b = { name: 'mmproj-Qwen3.5-9B-f16.gguf', path: 'D:/m/mmproj9.gguf', size: 0.9 * 1024 ** 3, mmproj: true };
const coder27 = { name: 'Qwen3.6-27B-Q5_K_M.gguf', path: 'D:/m/27b.gguf', size: 20 * 1024 ** 3 };

// 1) 推荐必须指向 9B，即使机器上只装了 4B；不能被“已安装”带偏。
const r = a.advise({ hardware: hw, gpu: null, models: [fourB, mm4b, embed], profile: 'auto' });
if (r.profile !== 'cpu16') throw new Error('cpu profile mismatch');
if (!r.roles.find(x => x.key === 'main').label.includes('9B')) throw new Error('main should recommend 9B');
if (r.patch.chatModel) throw new Error('must not silently patch installed 4B as recommended main');
if (r.patch.embeddingModel !== 'D:/m/embed.gguf') throw new Error('embedding patch mismatch');
if (r.roles.find(x => x.key === 'vision').status !== 'missing') throw new Error('4B mmproj must not satisfy 9B vision');

// 2) 装了 9B + 同家族 mmproj 才能填入。
const r1 = a.advise({ hardware: hw, gpu: null, models: [nineB, mm9b, embed], profile: 'cpu16' });
if (r1.patch.chatModel !== 'D:/m/9b.gguf') throw new Error('9b patch mismatch');
if (r1.patch.mmproj !== 'D:/m/mmproj9.gguf') throw new Error('9b mmproj patch mismatch');
if (r1.roles.find(x => x.key === 'main').status !== 'installed') throw new Error('9b not detected');
if (!Array.isArray(r1.special) || r1.special.length < 6) throw new Error('special model routes missing');
if (r1.patch.visionEngine !== 'main') throw new Error('vision should reuse main mmproj');
if (!r1.special.find(x => x.key === 'music')) throw new Error('music route missing');

// 3) 24GB 档的代码推荐是 27B，不应把 30B-A3B 当成推荐。
const r2 = a.advise({
  hardware: { memGB: 32 },
  gpu: { name: 'RTX 4090', vramGB: 24 },
  models: [nineB, coder27],
  profile: 'auto',
});
if (r2.profile !== 'gpu24') throw new Error('gpu profile mismatch');
if (r2.patch.chatModel !== 'D:/m/9b.gguf') throw new Error('9b patch mismatch');
if (r2.roles.find(x => x.key === 'coder').status !== 'installed') throw new Error('27b coder not detected');
if (!r2.roles.find(x => x.key === 'coder').label.includes('27B')) throw new Error('coder should recommend 27B');

// 4) 32GB 显存要单独成档，不能被 24GB 档吞掉。
const r3 = a.advise({ hardware: { memGB: 64 }, gpu: { name: 'RTX 5090', vramGB: 32 }, models: [], profile: 'auto' });
if (r3.profile !== 'gpu32') throw new Error('32GB profile mismatch');

// 5) 本地档位每个角色都必须有真实模型源；云端档位允许只给 API 入口。
for (const profile of ['cpu16', 'cpu32', 'gpu8', 'gpu16', 'gpu24', 'gpu32', 'gpu48', 'gpu80', 'gpu160', 'gpu320']) {
  const roles = Object.values(a.advise({ profile }).roles);
  const missing = roles.filter(x => !x.downloadUrl).map(x => x.key);
  if (missing.length) throw new Error(`${profile} missing downloadUrl: ${missing.join(',')}`);
  const blocked = roles.filter(x => /huggingface\.co/i.test(x.downloadUrl || '')).map(x => x.key);
  if (blocked.length) throw new Error(`${profile} uses unreachable huggingface.co: ${blocked.join(',')}`);
}

// 6) 重排默认推荐必须是带分类头的 llama.cpp 转换版，否则分数全接近 0。
const rerank06 = a.advise({ profile: 'cpu16' }).roles.find(x => x.key === 'rerank');
if (!/zhiqian99\/Qwen3-Reranker-0\.6B-GGUF-llama_cpp/.test(rerank06.downloadUrl)) throw new Error('0.6B reranker must use classifier-head conversion');
const rerank8b = a.advise({ profile: 'gpu80' }).roles.find(x => x.key === 'rerank');
if (!/ebasking\/Qwen3-Reranker-8B-GGUF-llama_cpp/.test(rerank8b.downloadUrl)) throw new Error('8B reranker must use classifier-head conversion');

// 7) 有精确字节数和 SHA256 的直链必须固定提交；其余不得再用漂移的 /resolve/main。
for (const profile of ['cpu16', 'cpu32', 'gpu8', 'gpu16', 'gpu24', 'gpu32', 'gpu48', 'gpu80', 'gpu160', 'gpu320']) {
  const roles = Object.values(a.advise({ profile }).roles);
  const drift = roles.filter(x => /\/resolve\/main\//.test(x.downloadUrl || '')).map(x => x.key);
  if (drift.length) throw new Error(`${profile} has drifting /resolve/main: ${drift.join(',')}`);
}
const main9b = a.advise({ profile: 'cpu16' }).roles.find(x => x.key === 'main');
if (!/resolve\/3885219b6810b007914f3a7950a8d1b469d598a5\/Qwen3\.5-9B-Q4_K_M\.gguf/.test(main9b.downloadUrl)) throw new Error('9B main must use pinned commit');
console.log('model advisor checks passed');
