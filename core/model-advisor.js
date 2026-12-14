'use strict';

// 模型搭配建议：按硬件档位给出“应该下载/使用”的组合，而不是只给已安装文件做配对。
// 研究口径（2026-12，公开模型卡/榜单/本地实测文章）：
// - 主模型看 BFCL-V4 / TAU2 / LiveCodeBench；9B 是工具调用的实际分水岭（4B 明显掉档）。
// - 代码看 Qwen3.6-27B 的 SWE-bench；16GB 内存的纯 CPU 机器不硬塞 27B。
// - 视觉优先 Qwen3.5 系列原生视觉；llama.cpp 必须同时有同家族 mmproj。
// - 嵌入/重排用 Qwen3-Embedding/Reranker 0.6B；ASR 用 Qwen3-ASR。
// - 图片/视频按显存分档，CPU 机器不硬塞扩散模型。
// 注意：下面所有量化大小是“下载/占用参考”，不是运行限制；线程、上下文、GPU 层数仍在设置页可调。

const ROLE_ORDER = ['main', 'coder', 'vision', 'embedding', 'rerank', 'asr', 'image', 'video'];

const PROFILES = {
  cpu16: {
    label: 'CPU / 16GB 内存（低显存也按此档）',
    summary: '首选 Qwen3.5-9B Q4：工具调用比 4B 高一个档（BFCL-V4 66.1% vs 50.3%），权重约 5.7GB；CPU 上会慢一些，4B Q8 只作为速度备选。',
    roles: {
      main: {
        label: 'Qwen3.5-9B Q4_K_M',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: 'BFCL-V4 66.1%、TAU2 79.1%、LiveCodeBench v6 65.6%，原生 262K 上下文和视觉编码器；Q4 约 5.7GB，16GB 内存能留出 16K 上下文。',
        alt: '速度优先可换 Qwen3.5-4B Q8_0，但 BFCL-V4 只有 50.3%，复杂工具链更容易漏调用。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q4_K_M',
      },
      coder: {
        label: '复用主模型 Qwen3.5-9B',
        reuse: true,
        why: 'code_task 的 planner/coder/reviewer 走同一路模型；Qwen3.6-27B Q4 约 16.8GB，16GB 内存连权重都不够，不建议纯 CPU 常驻。',
      },
      vision: {
        label: 'Qwen3.5-9B + mmproj-BF16',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: '同一套 9B 权重带原生视觉：OCRBench 89.2%、VideoMME 84.5%；llama.cpp 还需要同家族 mmproj（约 0.9GB），只有文本权重不算视觉可用。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q4_K_M + mmproj-BF16',
      },
      embedding: {
        label: 'Qwen3-Embedding-0.6B Q8_0',
        match: ['qwen3-embedding-0.6b', 'qwen3_embedding_0.6b'],
        why: 'MTEB-Code 75.41，0.6B 在 CPU 上比 4B 嵌入更划算；建库时再换 4B。',
        download: 'Qwen/Qwen3-Embedding-0.6B-GGUF · Q8_0',
      },
      rerank: {
        label: 'Qwen3-Reranker-0.6B Q8_0',
        match: ['qwen3-reranker-0.6b', 'qwen3_reranker_0.6b'],
        why: 'MTEB-Code 73.42，BGE-reranker-v2-m3 只有 41.38；0.6B 足以做代码/中文重排。',
        download: 'Qwen/Qwen3-Reranker-0.6B-GGUF · Q8_0',
      },
      asr: {
        label: 'Qwen3-ASR-1.7B',
        match: ['qwen3-asr-1.7b', 'qwen3_asr_1.7b', 'qwen3-asr'],
        why: '中文/方言优先 Qwen3-ASR；1.7B 约 2.5GB、复杂音频更准，0.6B 只作为低延迟备选。',
        alt: 'Qwen3-ASR-0.6B：约 1GB，实时转写更快，WER 略高。',
        download: 'Qwen/Qwen3-ASR-1.7B',
      },
      image: {
        label: '在线 FLUX / 本地 FLUX.2 klein 4B',
        external: true,
        why: '当前 2GB 显存不适合本地扩散；在线或 SD WebUI 优先。本地 FLUX.2 klein 4B 约 5.3GB fp8，8GB 卡才起步。',
      },
      video: {
        label: '现有分段合成；12GB+ 显存换 Wan2.2 TI2V 5B',
        external: true,
        why: '现有 video_generate 是画面+TTS+ffmpeg 的稳定链路；真正扩散视频要 12GB 显存，CPU 不硬塞。',
      },
    },
  },
  cpu32: {
    label: 'CPU / 32GB 内存',
    summary: '主模型上 Qwen3.5-9B Q8：比 Q4 更稳，9.5GB 权重在 32GB 里能留长上下文；代码仍复用 9B。',
    roles: {
      main: {
        label: 'Qwen3.5-9B Q8_0',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: '32GB 内存可以上 Q8（约 9.5GB），减少量化损失；BFCL-V4 66.1%、原生 262K 和视觉。',
        alt: 'Qwen3.5-4B Q8 更快，但工具调用与长任务明显弱于 9B。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q8_0',
      },
      coder: {
        label: '复用主模型 Qwen3.5-9B',
        reuse: true,
        why: 'Qwen3.6-27B Q4 约 16.8GB，32GB 内存能加载但纯 CPU 生成很慢；除非做离线批量，不建议常驻。',
        alt: '离线批量可手动换 Qwen3.6-27B Q4_K_M（SWE-bench 77.2），但需要接受 CPU 低 tok/s。',
      },
      vision: {
        label: 'Qwen3.5-9B + mmproj-BF16',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: 'Q8 主模型配同家族 mmproj；OCR/截图直接用，不再额外塞 8B 视觉模型。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q8_0 + mmproj-BF16',
      },
      embedding: {
        label: 'Qwen3-Embedding-4B（离线建库）/ 0.6B（在线）',
        match: ['qwen3-embedding-4b', 'qwen3-embedding-0.6b'],
        why: '4B 代码检索更强，适合离线建库；在线问答仍用 0.6B 控制延迟。',
        download: 'Qwen/Qwen3-Embedding-4B-GGUF',
      },
      rerank: {
        label: 'Qwen3-Reranker-0.6B / 4B',
        match: ['qwen3-reranker-4b', 'qwen3-reranker-0.6b'],
        why: '4B 的 MTEB-Code 81.20，适合批量重排；实时检索 0.6B 足够。',
        download: 'Qwen/Qwen3-Reranker-4B-GGUF',
      },
      asr: {
        label: 'Qwen3-ASR-1.7B',
        match: ['qwen3-asr-1.7b', 'qwen3-asr'],
        why: '复杂中文、方言、会议录音优先 1.7B；0.6B 用于实时字幕。',
        download: 'Qwen/Qwen3-ASR-1.7B',
      },
      image: {
        label: '在线 FLUX / SD WebUI',
        external: true,
        why: '纯 CPU 不跑扩散；本地生图需要独显，当前档位走在线或外部 WebUI。',
      },
      video: {
        label: 'Wan2.2 TI2V 5B（需 12GB 显存）',
        external: true,
        why: '纯 CPU 不跑扩散视频；现有分段合成仍可用。',
      },
    },
  },
  gpu8: {
    label: '8GB 显存 / 16GB 内存',
    summary: '8GB 卡也能上 Qwen3.5-9B Q4（约 7GB@8K），比 4B 的工具调用更可靠；图像从 FLUX.2 klein/SDXL 起步。',
    roles: {
      main: {
        label: 'Qwen3.5-9B Q4_K_M',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: 'Q4 文件 5.7GB，8K 上下文约 7GB 显存；BFCL-V4 66.1%，比 4B 的 50.3% 更适合代理。',
        alt: 'Qwen3.5-4B Q8 更宽松，但复杂工具链容易掉档。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q4_K_M',
      },
      coder: { label: '复用主模型 Qwen3.5-9B', reuse: true, why: '同一时间只常驻一个主模型，避免 8GB 爆显存；27B 代码模型放不下。' },
      vision: {
        label: 'Qwen3.5-9B + mmproj-BF16',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: '9B 原生视觉配 mmproj；8GB 卡优先短上下文，避免视觉编码器和 KV 一起挤爆。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q4_K_M + mmproj-BF16',
      },
      embedding: { label: 'Qwen3-Embedding-0.6B Q8_0', match: ['qwen3-embedding-0.6b'], why: '嵌入不占主模型显存，0.6B 足够代码检索。', download: 'Qwen/Qwen3-Embedding-0.6B-GGUF' },
      rerank: { label: 'Qwen3-Reranker-0.6B Q8_0', match: ['qwen3-reranker-0.6b'], why: '检索后重排，0.6B 已覆盖代码/中文。', download: 'Qwen/Qwen3-Reranker-0.6B-GGUF' },
      asr: { label: 'Qwen3-ASR-0.6B（实时）/ 1.7B（复杂）', match: ['qwen3-asr'], why: '实时字幕用 0.6B，会议/方言换 1.7B。', download: 'Qwen/Qwen3-ASR-1.7B' },
      image: { label: 'FLUX.2 klein 4B fp8 / SDXL', external: true, why: 'klein 4B 约 5.3GB fp8，8GB 卡可起步；SDXL 生态更成熟。' },
      video: { label: 'Wan2.2 TI2V 5B 低分辨率草稿', external: true, why: '8GB 只能低分辨率/短视频，生产建议 12GB+。' },
    },
  },
  gpu16: {
    label: '16GB 显存 / 32GB 内存',
    summary: '9B Q8 做常驻主模型；代码任务按需换 Qwen3.6-27B Q4（SWE-bench 77.2），16GB 显存要短上下文并留显存余量。',
    roles: {
      main: {
        label: 'Qwen3.5-9B Q8_0',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: '9.5GB 权重 + 中等上下文，16GB 显存可常驻；BFCL-V4 66.1%，视觉/长上下文都保留。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q8_0',
      },
      coder: {
        label: 'Qwen3.6-27B Q4_K_M（按需，文本模式）',
        match: ['qwen3.6-27b', 'qwen3-6-27b'],
        why: 'SWE-bench Verified 77.2、Terminal-Bench 2.0 59.3；Q4 约 16.8GB，16GB 显存需要短上下文/部分 offload，用 --no-mmproj 只跑文本。',
        alt: '代码任务不重时继续用主模型 9B，省一次换模型的时间。',
        download: 'unsloth/Qwen3.6-27B-GGUF · Q4_K_M',
      },
      vision: {
        label: 'Qwen3.5-9B + mmproj-BF16',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: '主模型自带视觉；代码模型 27B 只用于文本，不要同时加载两套大权重。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q8_0 + mmproj-BF16',
      },
      embedding: { label: 'Qwen3-Embedding-0.6B（在线）/ 4B（离线）', match: ['qwen3-embedding-0.6b', 'qwen3-embedding-4b'], why: '在线检索 0.6B 省显存；离线建库可换 4B。' },
      rerank: { label: 'Qwen3-Reranker-0.6B / 4B', match: ['qwen3-reranker-0.6b', 'qwen3-reranker-4b'], why: '实时用 0.6B，批量用 4B（MTEB-Code 81.20）。' },
      asr: { label: 'Qwen3-ASR-1.7B', match: ['qwen3-asr'], why: '1.7B 复杂中文更稳，0.6B 用于实时。' },
      image: { label: 'Qwen-Image Q4 / FLUX.2 klein 4B', external: true, why: 'Qwen-Image 中文文字强，Q4 约 16GB 很紧；klein 4B 更省。' },
      video: { label: 'Wan2.2 TI2V 5B（12GB 实测可跑）', external: true, why: '576×1024、81 帧、6 步，12GB 实测约 60 秒/镜；16GB 更宽松。' },
    },
  },
  gpu24: {
    label: '24GB 显存 / 32-64GB 内存',
    summary: '9B Q8 常驻 + Qwen3.6-27B Q5 代码模型：代码质量优先选 27B（77.2 SWE），速度优先选 35B-A3B。',
    roles: {
      main: { label: 'Qwen3.5-9B Q8_0', match: ['qwen3.5-9b'], why: '工具调用 66.1%，24GB 可留更长上下文；主模型不参与生图/视频。', download: 'Qwen/Qwen3.5-9B-GGUF · Q8_0' },
      coder: { label: 'Qwen3.6-27B Q5_K_M（代码）', match: ['qwen3.6-27b', 'qwen3-6-27b'], why: 'SWE-bench 77.2、Terminal-Bench 59.3；Q5 约 20GB，24GB 卡可跑中等上下文。', alt: '要更高吞吐可换 Qwen3.6-35B-A3B Q4（约 22GB，3B 激活），但 SWE 73.4 略低。', download: 'unsloth/Qwen3.6-27B-GGUF · Q5_K_M' },
      vision: { label: 'Qwen3.5-9B + mmproj-BF16', match: ['qwen3.5-9b'], why: '主模型原生视觉，24GB 可给长截图/视频帧。', download: 'Qwen/Qwen3.5-9B-GGUF · Q8_0 + mmproj-BF16' },
      embedding: { label: 'Qwen3-Embedding-4B', match: ['qwen3-embedding-4b'], why: '代码检索 4B 更强，24GB 足够。', download: 'Qwen/Qwen3-Embedding-4B-GGUF' },
      rerank: { label: 'Qwen3-Reranker-4B', match: ['qwen3-reranker-4b'], why: 'MTEB-Code 81.20。', download: 'Qwen/Qwen3-Reranker-4B-GGUF' },
      asr: { label: 'Qwen3-ASR-1.7B', match: ['qwen3-asr'], why: '复杂中文/方言更稳。', download: 'Qwen/Qwen3-ASR-1.7B' },
      image: { label: 'Qwen-Image Q4 / FLUX.2 dev Q4', external: true, why: 'Qwen-Image 文字强；FLUX.2 dev 写实更强但更吃显存。' },
      video: { label: 'Wan2.1 I2V 14B / Wan2.2 5B 草稿', external: true, why: '14B 保脸和画质更好；LTX-2.3 22B 仍建议 32GB+。' },
    },
  },
  gpu32: {
    label: '32GB+ 显存 / 64GB 内存',
    summary: '9B Q8 主模型 + 27B Q6 代码模型；视频可尝试 LTX-2.3 22B，但先做显存实测。',
    roles: {
      main: { label: 'Qwen3.5-9B Q8_0', match: ['qwen3.5-9b'], why: '主智能体不需要最大模型；9B Q8 工具调用稳定，把大显存留给代码/视频。', download: 'Qwen/Qwen3.5-9B-GGUF · Q8_0' },
      coder: { label: 'Qwen3.6-27B Q6_K', match: ['qwen3.6-27b'], why: 'Q6 约 22-30GB，32GB 卡可放；SWE-bench 77.2，比 35B-A3B 更适合精细代码。', alt: 'Qwen3-Coder-Next 80B-A3B Q4 约 52GB，需 64GB 以上内存，不是本档首选。', download: 'unsloth/Qwen3.6-27B-GGUF · Q6_K' },
      vision: { label: 'Qwen3.5-9B + mmproj-BF16', match: ['qwen3.5-9b'], why: '主模型原生视觉；如果需要更强视觉再上 Qwen3-VL-8B。', download: 'Qwen/Qwen3.5-9B-GGUF · Q8_0 + mmproj-BF16' },
      embedding: { label: 'Qwen3-Embedding-4B / 8B', match: ['qwen3-embedding-4b', 'qwen3-embedding-8b'], why: '代码检索 4B/8B 更强，离线建库用。', download: 'Qwen/Qwen3-Embedding-4B-GGUF' },
      rerank: { label: 'Qwen3-Reranker-4B / 8B', match: ['qwen3-reranker-4b', 'qwen3-reranker-8b'], why: '4B MTEB-Code 81.20；8B 只在批量离线时值得。', download: 'Qwen/Qwen3-Reranker-4B-GGUF' },
      asr: { label: 'Qwen3-ASR-1.7B', match: ['qwen3-asr'], why: '复杂音频首选 1.7B。' },
      image: { label: 'Qwen-Image Q4 / FLUX.2 dev Q4', external: true, why: '32GB 可给 Qwen-Image 更长上下文/更高分辨率。' },
      video: { label: 'Wan2.2 5B / LTX-2.3 22B（实测）', external: true, why: 'LTX-2.3 22B 官方最低约 32GB，24GB 不建议当主力；先小分辨率验证。' },
    },
  },
};

function norm(s) { return String(s || '').toLowerCase().replace(/\\/g, '/'); }
function familyKey(name) {
  const n = norm(name);
  const m = n.match(/qwen[0-9.]*(?:-vl)?[-_.]?[0-9.]+b/);
  if (m) return m[0].replace(/[_.]/g, '-');
  const mm = n.match(/mmproj[-_.]?(qwen[0-9.]*[-_.]?[0-9.]+b)/);
  return mm ? mm[1].replace(/[_.]/g, '-') : '';
}
function hasModel(models, patterns) {
  return (models || []).find(m => !m.mmproj && patterns.some(p => norm(m.name).includes(p))) || null;
}
function modelText(m, fallback) {
  if (!m) return '未安装 · 推荐 ' + fallback;
  return (m.name || fallback) + ' · ' + ((m.size || 0) / 1024 / 1024 / 1024).toFixed(2) + 'GB';
}
function detectProfile(hardware, gpu) {
  const ram = Number(hardware && hardware.memGB) || 0;
  const vram = Number(gpu && gpu.vramGB) || 0;
  if (vram >= 30) return 'gpu32';
  if (vram >= 22) return 'gpu24';
  if (vram >= 11) return 'gpu16';
  if (vram >= 5) return 'gpu8';
  if (ram >= 28) return 'cpu32';
  return 'cpu16';
}

function advise(opts) {
  const hardware = opts.hardware || {};
  const gpu = opts.gpu || null;
  const models = opts.models || [];
  const wanted = String(opts.profile || 'auto');
  const profileKey = wanted !== 'auto' && PROFILES[wanted] ? wanted : detectProfile(hardware, gpu);
  const profile = PROFILES[profileKey];
  const roles = [];
  const patch = {};
  let mainFound = null;
  let visionFound = null;
  for (const key of ROLE_ORDER) {
    const spec = profile.roles[key];
    if (!spec) continue;
    let found = spec.external || spec.reuse ? null : hasModel(models, spec.match || []);
    // 视觉必须同时有同家族 mmproj；只有文本权重不能算“视觉可用”。
    if (found && key === 'vision') {
      const fk = familyKey(found.name);
      const mm = (models || []).find(m => (m.mmproj || norm(m.name).includes('mmproj')) && familyKey(m.name) === fk);
      if (!fk || !mm) found = null;
    }
    let status = 'missing';
    if (spec.external) status = 'external';
    else if (spec.reuse) status = 'reuse';
    else if (found) status = 'installed';
    if (found && key === 'main') mainFound = found;
    if (found && key === 'vision') visionFound = found;
    roles.push({
      key,
      title: ({ main: '主智能体 / 工具路由', coder: '代码子任务', vision: '视觉 / 截图', embedding: '知识库检索', rerank: '检索重排', asr: '语音转写', image: '图片生成', video: '视频生成' })[key] || key,
      label: spec.label,
      why: spec.why || '',
      alt: spec.alt || '',
      download: spec.download || '',
      reuse: !!spec.reuse,
      external: !!spec.external,
      status,
      found: found ? { path: found.path, name: found.name, size: found.size, mmproj: !!found.mmproj } : null,
      shown: modelText(found, spec.label),
    });
    if (!found || spec.reuse) continue;
    if (key === 'main') patch.chatModel = found.path;
    if (key === 'vision' && found.mmproj) patch.mmproj = found.path;
    if (key === 'embedding') patch.embeddingModel = found.path;
  }
  // 视觉投影常常是单独文件；只匹配主模型/视觉模型同家族，避免 4B 投影配 9B。
  if (!patch.mmproj) {
    const wantedKeys = [mainFound, visionFound].filter(Boolean).map(m => familyKey(m.name)).filter(Boolean);
    const mm = (models || []).find(m => {
      if (!(m.mmproj || norm(m.name).includes('mmproj'))) return false;
      if (!wantedKeys.length) return false;
      return wantedKeys.includes(familyKey(m.name));
    });
    if (mm) patch.mmproj = mm.path;
  }
  const warnings = [];
  if (profileKey === 'cpu16' && Number(hardware.memGB) < 15) warnings.push('内存低于 15GB：Qwen3.5-9B Q4 权重约 5.7GB，先关掉占内存的应用再加载。');
  if (gpu && Number(gpu.vramGB) > 0 && Number(gpu.vramGB) < 5) warnings.push('检测到 ' + gpu.name + '（' + gpu.vramGB + 'GB 显存）：Qwen3.5-9B 建议 gpuLayers=0，不要把小显存硬顶满。');
  if (profileKey === 'cpu16' || profileKey === 'cpu32') warnings.push('纯 CPU 不建议本地扩散视频/生图；图片/视频走在线或外部 WebUI。');
  if (profileKey === 'cpu16') warnings.push('9B Q4 在 CPU 上会比 4B Q8 慢；如果要求即时响应，再手动换 4B，但工具调用准确率会下降。');
  return {
    ok: true,
    hardware,
    gpu,
    profile: profileKey,
    profileLabel: profile.label,
    summary: profile.summary,
    roles,
    patch,
    warnings,
    note: '推荐组合是公开模型/榜单给出的目标，不是“只挑已安装文件”；已安装状态只用于提示，不改变推荐。',
  };
}

module.exports = { PROFILES, ROLE_ORDER, advise, detectProfile };
