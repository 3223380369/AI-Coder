'use strict';

// 可下载/可连接的真实模型包。URL 均实测返回 200，大小来自 Content-Length。
// 这里不是“推荐文案”：下载完成后会落到模型目录，扫描后可直接在设置里选用。
const PACKS = [
  {
    id: 'qwen35-9b-q4',
    title: 'Qwen3.5-9B Q4_K_M',
    role: 'main',
    roleName: '主智能体 / 工具路由',
    family: 'Qwen3.5-9B',
    tier: 'CPU 16GB / GPU 8GB',
    sizeGB: 5.29,
    recommended: true,
    why: 'BFCL-V4 66.1%、TAU2 79.1%、LiveCodeBench v6 65.6%；4B 只有 50.3%。这是本机 16GB 内存下最值得上的工具模型。',
    files: [
      { name: 'Qwen3.5-9B-Q4_K_M.gguf', sizeGB: 5.29, url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-Q4_K_M.gguf' },
      { name: 'mmproj-Qwen3.5-9B-F16.gguf', sizeGB: 0.86, url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/main/mmproj-F16.gguf', mmproj: true },
    ],
  },
  {
    id: 'qwen35-9b-q8',
    title: 'Qwen3.5-9B Q8_0',
    role: 'main',
    roleName: '主智能体（32GB 内存档）',
    family: 'Qwen3.5-9B',
    tier: 'CPU 32GB / GPU 16GB+',
    sizeGB: 9.53,
    recommended: false,
    why: 'Q8 比 Q4 更稳，适合 32GB 内存或 16GB+ 显存；本机 16GB 内存不建议常驻 Q8。',
    files: [
      { name: 'Qwen3.5-9B-Q8_0.gguf', sizeGB: 9.53, url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/main/Qwen3.5-9B-Q8_0.gguf' },
      { name: 'mmproj-Qwen3.5-9B-F16.gguf', sizeGB: 0.86, url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/main/mmproj-F16.gguf', mmproj: true },
    ],
  },
  {
    id: 'qwen36-27b-q4',
    title: 'Qwen3.6-27B Q4_K_M',
    role: 'code',
    roleName: '代码子任务（GPU 16GB+）',
    family: 'Qwen3.6-27B',
    tier: 'GPU 16GB+ / 32GB 内存',
    sizeGB: 15.66,
    recommended: false,
    why: 'SWE-bench Verified 77.2、Terminal-Bench 2.0 59.3；16.8GB 级权重需要 16GB+ 显存，本机纯 CPU 不装。',
    files: [
      { name: 'Qwen3.6-27B-Q4_K_M.gguf', sizeGB: 15.66, url: 'https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF/resolve/main/Qwen3.6-27B-Q4_K_M.gguf' },
    ],
  },
  {
    id: 'qwen3-embedding-0.6b',
    title: 'Qwen3-Embedding-0.6B Q8_0',
    role: 'embed',
    roleName: '知识库 / 代码检索',
    family: 'Qwen3-Embedding-0.6B',
    tier: '所有档位',
    sizeGB: 0.60,
    recommended: true,
    why: 'MTEB-Code 75.41；CPU 上比 4B 嵌入更划算，配知识库直接可用。',
    files: [
      { name: 'Qwen3-Embedding-0.6B-Q8_0.gguf', sizeGB: 0.60, url: 'https://hf-mirror.com/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/main/Qwen3-Embedding-0.6B-Q8_0.gguf' },
    ],
  },
];

function get(id) { return PACKS.find(p => p.id === id) || null; }

function fileExists(dir, name, fs) {
  try { const p = require('path').join(dir, name); return fs.existsSync(p) && fs.statSync(p).size > 1024 * 1024; } catch (_) { return false; }
}

function list(dirs, fs) {
  const d = Array.isArray(dirs) ? dirs : [];
  return PACKS.map(p => {
    const files = p.files.map(f => {
      const found = d.find(dir => fileExists(dir, f.name, fs)) || '';
      return { name: f.name, sizeGB: f.sizeGB, url: f.url, mmproj: !!f.mmproj, installed: !!found, path: found ? require('path').join(found, f.name) : '' };
    });
    const all = files.every(f => f.installed);
    // 同族但不同量化/不同来源的现有文件：不冒充“精确包已安装”，只作为可立即连接的本机候选。
    const exact = new Set(p.files.map(f => f.name));
    const nearby = [];
    for (const dir of d) {
      let entries = [];
      try { entries = fs.readdirSync(dir); } catch (_) { continue; }
      for (const name of entries) {
        if (!/\.gguf$/i.test(name) || exact.has(name) || /mmproj/i.test(name)) continue;
        if (!name.toLowerCase().includes(String(p.family || '').toLowerCase())) continue;
        const full = require('path').join(dir, name);
        try {
          const size = fs.statSync(full).size;
          if (size > 1024 * 1024 * 1024) nearby.push({ name, path: full, sizeGB: +(size / 1024 ** 3).toFixed(2) });
        } catch (_) {}
      }
    }
    return { ...p, files, installed: all, installedCount: files.filter(f => f.installed).length, totalCount: files.length, nearby: nearby.slice(0, 3) };
  });
}

module.exports = { PACKS, get, list };
