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

// 每个项目功能角色的“全网备选”，用于告诉用户本地之外还有哪些模型可接。
// 这不是安装清单；本机连接仍以 label/下载项为准。
const WEB_OPTIONS = {
  main: 'Claude Opus 5 / GPT-5.6 Sol / Gemini 3.1 Pro / Qwen3.5-397B-A17B',
  coder: 'Claude Opus 5 / GPT-5.6 Sol / Grok 4.6 / GLM-5.3 / Qwen3-Coder-480B',
  vision: 'Gemini 3.1 Pro / Claude Opus 5 / Qwen3-VL-235B-A22B',
  embedding: 'Qwen3-Embedding-8B / Gemini Embedding 2 / Cohere Embed 4',
  rerank: 'Qwen3-Reranker-8B / Cohere Rerank 3.5',
  asr: 'Whisper large-v3 / Qwen3-ASR-Flash / Gemini 3 audio',
  image: 'FLUX.2 pro / Qwen-Image / GPT Image 2 / Midjourney v7',
  video: 'Veo 3.1 / Sora 2 / Kling 2.5 / Wan2.2',
  aux: 'Gemini 3.1 Pro / GPT-5.6 audio',
  search: 'Gemini 3.1 Pro / GPT-5.6 / Claude Opus 5',
};

const PROFILES = {
  cpu16: {
    label: 'CPU / 16GB 内存（低显存也按此档）',
    summary: '首选 Qwen3.5-9B Q4；本机已装的 MiMo-V2.6-9B 是它的 agent 微调版，SWE Pro 44.6 / Terminal 37.1，工具任务优先保持 MiMo，纯通用可换 Qwen3.5-9B。CPU 上 9B 会慢一些，4B Q8 只作速度备选。',
    roles: {
      main: {
        label: 'Qwen3.5-9B Q4_K_M',
        match: ['qwen3.5-9b', 'qwen3-5-9b'],
        why: 'BFCL-V4 66.1%、TAU2 79.1%、LiveCodeBench v6 65.6%，原生 262K 上下文和视觉编码器；Q4 约 5.7GB，16GB 内存能留出 16K 上下文。',
        alt: '速度优先可换 Qwen3.5-4B Q8_0，但 BFCL-V4 只有 50.3%，复杂工具链更容易漏调用。',
        download: 'Qwen/Qwen3.5-9B-GGUF · Q4_K_M',
      },
      coder: {
        label: 'Qwen2.5-Coder-3B Q4_K_M（独立代码槽）',
        match: ['coder3b', 'qwen2.5-coder-3b'],
        why: '代码任务单独加载 coder 槽，planner/coder/reviewer 不再和主模型抢上下文；3B Q4 约 2.1GB，16GB 内存可常驻，CPU 生成速度远高于 9B。',
        alt: '要更强代码能力可换 Qwen3.5-Coder-4B/7B，但 CPU 单次延迟会明显上升。',
        download: 'Qwen/Qwen2.5-Coder-3B-Instruct-GGUF · Q4_K_M',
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
        label: 'Z-Image Turbo Q4_K（中英双语，本地）',
        match: ['z_image_turbo', 'z-image'],
        why: '中文提示词和中文画面文字是原生能力，6B 模型 Q4 扩散权重约 3.6GB，配 Qwen3-4B Q4 文本编码器（约 2.5GB）和 ae VAE（约 0.3GB）共约 6.7GB；8 步、CFG 1，16GB 内存可用 CPU 卸载跑 1024。',
        alt: 'SD1.5 只保留为英文快速草稿；它不认中文提示词。Qwen-Image 2.1 Turbo 中文排版更强，但 7B + 8B 编码器更吃内存，适合 32GB 以上。',
        download: 'leejet/Z-Image-Turbo-GGUF · z_image_turbo-Q4_K.gguf + unsloth/Qwen3-4B-Instruct-2507-GGUF · Q4_K_M + Comfy-Org/z_image_turbo ae.safetensors',
        downloadUrl: 'https://hf-mirror.com/leejet/Z-Image-Turbo-GGUF',
      },
      video: {
        label: 'Wan2.2 TI2V-5B（中文优先，24GB 级）',
        external: true,
        why: 'Wan 系列用支持中文的 umT5 文本编码，中文提示和中文画面文字比英文系视频模型稳；5B TI2V 适合 24GB 显存档，16GB 本机仍用现有分镜+ffmpeg 链路。',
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
        label: 'Wan2.2 TI2V 5B（约 24GB 显存）',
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
      image: { label: 'FLUX.2 klein 4B fp8 / SDXL', external: true, why: 'klein 4B 官方约 13GB 显存，FP8/Q4 约 8.4GB；8GB 卡很紧，12GB+ 更稳；SDXL 生态更成熟。' },
      video: { label: 'Wan2.2 TI2V 5B 低分辨率草稿', external: true, why: '5B 官方 720p 口径约 24GB；8GB 只能低分辨率/短视频草稿，生产不建议。' },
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
      video: { label: 'Wan2.2 TI2V 5B（24GB 级）', external: true, why: '官方 720p 口径约 24GB；12GB 只能低分辨率草稿，16GB 更宽松。' },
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
  gpu48: {
    label: '48GB 显存 / 64GB+ 内存（高性能档）',
    summary: '主模型上 Qwen3.6-27B Q8；代码单独用 Qwen3-Coder-Next 80B-A3B Q4；嵌入/重排升 8B。',
    roles: {
      main: { label: 'Qwen3.6-27B Q8_0', match: ['qwen3.6-27b'], why: '27B 在 48GB 卡上可用 Q8，通用智能体、长上下文和代码审阅明显强于 9B；工具调用仍建议配 Qwen3.5-9B 做快路由。', alt: 'Qwen3.5-9B Q8：工具路由更快，复杂代码审阅交给 27B。', download: 'unsloth/Qwen3.6-27B-GGUF · Q8_0' },
      coder: { label: 'Qwen3-Coder-Next 80B-A3B Q4_K_M', match: ['qwen3-coder-next'], why: '80B 总参 / 3B 激活，Q4 约 45GB；SWE 级代码修复比 27B 更稳，48GB 卡可放。', alt: 'Qwen3.6-27B Q8：单卡更轻，适合日常改码。', download: 'unsloth/Qwen3-Coder-Next-GGUF · Q4_K_M' },
      vision: { label: 'Qwen3.6-27B + mmproj / Qwen3-VL-8B', match: ['qwen3.6-27b'], why: '通用视觉用 27B+同家族 mmproj；只做截图/OCR 时 Qwen3-VL-8B 更省显存。', download: 'Qwen3.6-27B + mmproj' },
      embedding: { label: 'Qwen3-Embedding-8B Q8', match: ['qwen3-embedding-8b'], why: '批量建库用 8B，离线质量优先；在线问答仍可切 0.6B 降延迟。', alt: 'Qwen3-Embedding-4B：质量/显存折中。', download: 'Qwen/Qwen3-Embedding-8B-GGUF · Q8_0' },
      rerank: { label: 'Qwen3-Reranker-8B Q8', match: ['qwen3-reranker-8b'], why: '大批量代码/中文检索重排用 8B；实时链路可回退 0.6B。', alt: 'Qwen3-Reranker-4B / 0.6B。', download: 'Qwen/Qwen3-Reranker-8B-GGUF · Q8_0' },
      asr: { label: 'Qwen3-ASR-1.7B', match: ['qwen3-asr'], why: '复杂会议/方言优先 1.7B；在线可接 Whisper large-v3。' },
      image: { label: 'Qwen-Image / FLUX.2 dev', external: true, why: '48GB 可本地跑 Qwen-Image 或 FLUX.2 dev；文字海报优先 Qwen-Image。' },
      video: { label: 'Wan2.2 14B / LTX-2.3 22B', external: true, why: '48GB 可跑 14B 视频或 LTX-2.3；先低分辨率验证显存峰值。' },
    },
  },
  gpu80: {
    label: '80GB 显存 / 128GB 内存（工作站档）',
    summary: '代码主力 Qwen3-Coder-Next 80B Q6；主智能体 27B Q8 / 9B 快路由；云端旗舰作为质量上限。',
    roles: {
      main: { label: 'Qwen3.6-27B Q8 + Qwen3.5-9B 快路由', match: ['qwen3.6-27b', 'qwen3.5-9b'], why: '9B 负责意图/工具路由，27B 负责复杂规划；比单一大模型更稳，也保留低延迟。', alt: 'Claude Opus 5 / GPT-5.6 Sol（API）作质量上限。', download: 'Qwen3.6-27B Q8 + Qwen3.5-9B Q8' },
      coder: { label: 'Qwen3-Coder-Next 80B-A3B Q6_K', match: ['qwen3-coder-next'], why: '80B Q6 约 60GB，80GB 卡可常驻；长仓库修复和终端任务比 27B 更强。', alt: 'Qwen3-Coder-480B-A35B Q2 需 160GB+，本档不常驻。', download: 'unsloth/Qwen3-Coder-Next-GGUF · Q6_K' },
      vision: { label: 'Qwen3.5-397B-A17B Q2 + mmproj', match: ['qwen3.5-397b'], why: '80GB 可放 397B 的低比特量化做通用视觉/长视频理解；精度敏感任务仍建议云端。', alt: 'Qwen3-VL-235B（API/多卡）。', download: 'Qwen3.5-397B-A17B · Q2_K + mmproj' },
      embedding: { label: 'Qwen3-Embedding-8B Q8', match: ['qwen3-embedding-8b'], why: '8B 建库质量优先；80GB 可并行多路。', download: 'Qwen/Qwen3-Embedding-8B-GGUF · Q8_0' },
      rerank: { label: 'Qwen3-Reranker-8B Q8', match: ['qwen3-reranker-8b'], why: '8B 重排，适合大知识库/代码库。', download: 'Qwen/Qwen3-Reranker-8B-GGUF · Q8_0' },
      asr: { label: 'Whisper large-v3 / Qwen3-ASR-1.7B', match: ['qwen3-asr'], why: '多语种/噪声会议用 Whisper large-v3；中文短音频用 Qwen3-ASR。' },
      image: { label: 'FLUX.2 dev / Qwen-Image', external: true, why: '80GB 可高分辨率批量出图；商用授权需按模型许可确认。' },
      video: { label: 'Wan2.2 14B / LTX-2.3 22B / 云端 Veo', external: true, why: '本地 14B/22B 可跑，长镜头和一致性仍建议云端旗舰。' },
    },
  },
  gpu160: {
    label: '160GB 显存 / 256GB 内存（大工作站）',
    summary: '本地可上 397B 级 MoE；代码可上 480B 级低比特；主智能体仍建议 27B/9B 分工，避免单模型过慢。',
    roles: {
      main: { label: 'Qwen3.5-397B-A17B Q3_K', match: ['qwen3.5-397b'], why: '397B 总参 / 17B 激活，Q3 约 150GB；长上下文和复杂规划接近云端旗舰，但 CPU 卸载会明显变慢。', alt: 'Qwen3.6-27B Q8：延迟更低，适合日常。', download: 'Qwen/Qwen3.5-397B-A17B-GGUF · Q3_K' },
      coder: { label: 'Qwen3-Coder-480B-A35B Q2_K / Q3', match: ['qwen3-coder-480b'], why: '480B 总参 / 35B 激活，Q2 约 140GB、Q3 约 200GB；仓库级修复优先，但必须实测显存峰值。', alt: 'Qwen3-Coder-Next 80B Q6：更稳的日常代码主力。', download: 'unsloth/Qwen3-Coder-480B-GGUF · Q2_K' },
      vision: { label: 'Qwen3.5-397B-A17B + mmproj', match: ['qwen3.5-397b'], why: '397B 原生视觉做长视频/复杂截图理解；普通 OCR 仍可用 9B/27B。', alt: 'Gemini 3.1 Pro API。', download: 'Qwen3.5-397B-A17B + mmproj' },
      embedding: { label: 'Qwen3-Embedding-8B Q8', match: ['qwen3-embedding-8b'], why: '8B 已足够；更大嵌入模型收益递减。' },
      rerank: { label: 'Qwen3-Reranker-8B Q8', match: ['qwen3-reranker-8b'], why: '8B 重排，大库离线批量。' },
      asr: { label: 'Whisper large-v3 / Qwen3-ASR-1.7B', match: ['qwen3-asr'], why: '本地多语种用 Whisper；中文实时用 Qwen3-ASR。' },
      image: { label: 'FLUX.2 dev / Qwen-Image', external: true, why: '160GB 可批量高分辨率；视频/图片商用授权单独确认。' },
      video: { label: 'Wan2.2 14B / LTX-2.3 22B', external: true, why: '本地可跑中长视频；一致性/长镜头仍可接 Veo 3.1。' },
    },
  },
  gpu320: {
    label: '320GB+ 显存 / 512GB 内存（不限性能本地档）',
    summary: '本地可常驻 Kimi-K2.5 / DeepSeek-V3.2 / Qwen3-Coder-480B 的低比特版；质量上限与云端旗舰交叉验证。',
    roles: {
      main: { label: 'Kimi-K2.5 UD-Q3_K_XL / Qwen3.5-397B Q4', match: ['kimi-k2.5', 'qwen3.5-397b'], why: 'Kimi-K2.5 Q3 约 480GB，320GB 需部分卸载；397B Q4 约 220GB 更稳。两者都适合超长上下文/复杂规划。', alt: 'DeepSeek-V3.2 Q3 / GLM-5.1 IQ4_XS。', download: 'unsloth/Kimi-K2.5-GGUF · UD-Q3_K_XL' },
      coder: { label: 'Qwen3-Coder-480B-A35B Q4_K_XL', match: ['qwen3-coder-480b'], why: '480B Q4 约 276GB，320GB 可放；仓库级多文件修复的本地上限。', alt: 'Kimi-K2.5 Q3 / DeepSeek-V3.2 Q4（430GB 需 512GB）。', download: 'unsloth/Qwen3-Coder-480B-GGUF · Q4_K_XL' },
      vision: { label: 'Qwen3.5-397B Q4 + mmproj / Gemini 3.1 Pro', match: ['qwen3.5-397b'], why: '本地 397B 视觉做长视频；云端 Gemini 3.1 Pro 仍是多模态质量上限。', download: 'Qwen3.5-397B-A17B · Q4 + mmproj' },
      embedding: { label: 'Qwen3-Embedding-8B Q8', match: ['qwen3-embedding-8b'], why: '8B 建库；多路并发可复制实例。' },
      rerank: { label: 'Qwen3-Reranker-8B Q8', match: ['qwen3-reranker-8b'], why: '8B 重排。' },
      asr: { label: 'Whisper large-v3 / Qwen3-ASR-1.7B', match: ['qwen3-asr'], why: '本地多语种 Whisper；中文实时 Qwen3-ASR。' },
      image: { label: 'FLUX.2 dev / Qwen-Image', external: true, why: '批量高分辨率本地出图；商用授权确认。' },
      video: { label: 'Wan2.2 14B / LTX-2.3 22B / Veo 3.1', external: true, why: '本地 14B/22B；长片一致性接云端。' },
    },
  },
  cloud: {
    label: '云端旗舰 / 不限本地硬件',
    summary: '本地只保留 9B 快路由与轻量工具；主智能体、代码审阅、视觉、长视频走云端旗舰，按质量优先。',
    roles: {
      main: { label: 'Claude Opus 5 / GPT-5.6 Sol / Gemini 3.1 Pro', external: true, why: 'Arena/工具调用与长任务规划的第一梯队；本地 9B 只做路由和离线兜底。', alt: 'Qwen3.5-397B-A17B（可本地/私有云）。' },
      coder: { label: 'Claude Opus 5 / GPT-5.6 Sol / Grok 4.6', external: true, why: 'SWE-bench Verified 公开榜前三（97% / 96.2% / 95.6%）；复杂仓库修复优先云端。', alt: 'GLM-5.3 95.4% / DeepSeek V4 Pro / Qwen3-Coder-480B 本地。' },
      vision: { label: 'Gemini 3.1 Pro / Claude Opus 5', external: true, why: '长视频、复杂截图和多图推理优先 Gemini/Claude；本地 9B+mmproj 做离线 OCR。' },
      embedding: { label: 'Qwen3-Embedding-8B / Gemini Embedding 2', external: true, why: '大批量建库用云端嵌入；敏感数据留在本地 8B。' },
      rerank: { label: 'Qwen3-Reranker-8B / Cohere Rerank 3.5', external: true, why: '代码/中文重排本地 8B 足够；跨语种可用 Cohere。' },
      asr: { label: 'Whisper large-v3 / Qwen3-ASR-Flash', external: true, why: '多语种/噪声会议用 Whisper；中文实时用 Qwen3-ASR。' },
      image: { label: 'FLUX.2 pro / Qwen-Image / GPT Image 2', external: true, why: '文字海报优先 Qwen-Image，写实优先 FLUX.2 pro；按商用授权选。' },
      video: { label: 'Veo 3.1 / Sora 2 / Kling 2.5', external: true, why: '长镜头、角色一致性优先云端；本地 Wan2.2 做离线草稿。' },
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
function hasModel(models, patterns, label) {
  const candidates = (models || []).filter(m => !m.mmproj && patterns.some(p => norm(m.name).includes(p)));
  if (!candidates.length) return null;
  const q = quantOf(label);
  if (!q) return candidates[0];
  return candidates.find(m => quantOf(m.name) === q) || candidates[0];
}
function quantOf(s) {
  const m = String(s || '').match(/q(\d+(?:_[a-z0-9]+)?)/i);
  return m ? m[1].toUpperCase() : '';
}
function modelText(m, fallback) {
  if (!m) return '未安装 · 推荐 ' + fallback;
  return (m.name || fallback) + ' · ' + ((m.size || 0) / 1024 / 1024 / 1024).toFixed(2) + 'GB';
}
function downloadUrlFor(label) {
  const l = String(label || '');
  // 只有带真实字节数与 SHA256 的文件才给固定提交直链；其余只给仓库页，避免 /resolve/main 漂移。
  const REV_9B = '3885219b6810b007914f3a7950a8d1b469d598a5';
  const REV_27B = '82d411acf4a06cfb8d9b073a5211bf410bfc29bf';
  const REV_EMB06 = '370f27d7550e0def9b39c1f16d3fbaa13aa67728';
  const rules = [
    [/Qwen3\.5-9B Q4_K_M/, `https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/${REV_9B}/Qwen3.5-9B-Q4_K_M.gguf`],
    [/Qwen3\.5-9B Q8_0/, `https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/${REV_9B}/Qwen3.5-9B-Q8_0.gguf`],
    [/mmproj-BF16|mmproj-F16|9B \+ mmproj/, `https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF/resolve/${REV_9B}/mmproj-F16.gguf`],
    [/Qwen3\.5-9B|复用主模型/, 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF'],
    [/Qwen3\.6-27B Q4_K_M/, `https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF/resolve/${REV_27B}/Qwen3.6-27B-Q4_K_M.gguf`],
    [/Qwen3\.6-27B Q8_0/, 'https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF'],
    [/Qwen3\.6-27B Q5|Qwen3\.6-27B Q6/, 'https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF'],
    [/Qwen3\.6-27B/, 'https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF'],
    [/Qwen3-Coder-Next 80B-A3B Q4_K_M/, 'https://hf-mirror.com/unsloth/Qwen3-Coder-Next-GGUF'],
    [/Qwen3-Coder-Next 80B-A3B Q6_K/, 'https://hf-mirror.com/unsloth/Qwen3-Coder-Next-GGUF'],
    [/Qwen2\.5-Coder-3B/, 'https://hf-mirror.com/Qwen/Qwen2.5-Coder-3B-Instruct-GGUF'],
    [/Z-Image Turbo/, 'https://hf-mirror.com/leejet/Z-Image-Turbo-GGUF'],
    [/stable-diffusion-v1-5/i, 'https://modelscope.cn/models/gpustack/stable-diffusion-v1-5-GGUF/resolve/master/stable-diffusion-v1-5-Q4_1.gguf'],
    [/SD1\.5 Q4_1/i, 'https://modelscope.cn/models/gpustack/stable-diffusion-v1-5-GGUF/resolve/master/stable-diffusion-v1-5-Q4_1.gguf'],
    [/Qwen3\.5-397B-A17B Q3_K/, 'https://hf-mirror.com/unsloth/Qwen3.5-397B-A17B-GGUF'],
    [/Qwen3\.5-397B Q4|397B Q4/, 'https://hf-mirror.com/unsloth/Qwen3.5-397B-A17B-GGUF'],
    [/Qwen3\.5-397B/, 'https://hf-mirror.com/unsloth/Qwen3.5-397B-A17B-GGUF'],
    [/Qwen3-Coder-480B-A35B Q2_K/, 'https://hf-mirror.com/unsloth/Qwen3-Coder-480B-A35B-Instruct-GGUF'],
    [/Qwen3-Coder-480B-A35B Q4_K_XL/, 'https://hf-mirror.com/unsloth/Qwen3-Coder-480B-A35B-Instruct-GGUF'],
    [/Kimi-K2\.5 UD-Q3_K_XL/, 'https://hf-mirror.com/unsloth/Kimi-K2.5-GGUF'],
    [/Qwen3-Embedding-8B/, 'https://hf-mirror.com/Qwen/Qwen3-Embedding-8B-GGUF'],
    [/Qwen3-Embedding-4B/, 'https://hf-mirror.com/Qwen/Qwen3-Embedding-4B-GGUF'],
    [/Qwen3-Embedding-0\.6B/, `https://hf-mirror.com/Qwen/Qwen3-Embedding-0.6B-GGUF/resolve/${REV_EMB06}/Qwen3-Embedding-0.6B-Q8_0.gguf`],
    [/Qwen3-Reranker-8B/, 'https://hf-mirror.com/ebasking/Qwen3-Reranker-8B-GGUF-llama_cpp'],
    [/Qwen3-Reranker-4B/, 'https://hf-mirror.com/mradermacher/Qwen3-Reranker-4B-GGUF'],
    [/Qwen3-Reranker-0\.6B/, 'https://hf-mirror.com/zhiqian99/Qwen3-Reranker-0.6B-GGUF-llama_cpp'],
    [/FLUX\.2/, 'https://hf-mirror.com/black-forest-labs/FLUX.2-dev'],
    [/FLUX/, 'https://hf-mirror.com/black-forest-labs/FLUX.2-dev'],
    [/Qwen-Image/, 'https://hf-mirror.com/Qwen/Qwen-Image-2.1'],
    [/Wan2\.2/, 'https://hf-mirror.com/Wan-AI/Wan2.2-T2V-A14B'],
    [/Wan2\.1/, 'https://hf-mirror.com/Wan-AI/Wan2.1-I2V-14B-720P'],
    [/LTX-2\.3/, 'https://hf-mirror.com/Lightricks/LTX-2.3'],
    [/Qwen3-ASR-1\.7B/, 'https://hf-mirror.com/Qwen/Qwen3-ASR-1.7B'],
    [/Qwen3-ASR/, 'https://hf-mirror.com/Qwen/Qwen3-ASR-1.7B'],
    [/Whisper large-v3/, 'https://hf-mirror.com/openai/whisper-large-v3'],
    [/LFM3-Omni-2B/, 'https://hf-mirror.com/LiquidAI/LFM3-Omni-2B-GGUF'],
    [/Fathom-Search-4B/, 'https://hf-mirror.com/FractalAIResearch/Fathom-Search-4B'],
  ];
  const hit = rules.find(([re]) => re.test(l));
  return hit ? hit[1] : '';
}
function detectProfile(hardware, gpu) {
  const ram = Number(hardware && hardware.memGB) || 0;
  const vram = Number(gpu && gpu.vramGB) || 0;
  if (vram >= 300) return 'gpu320';
  if (vram >= 140) return 'gpu160';
  if (vram >= 70) return 'gpu80';
  if (vram >= 44) return 'gpu48';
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
    let found = spec.external || spec.reuse ? null : hasModel(models, spec.match || [], spec.label);
    // 视觉必须同时有同家族 mmproj；只有文本权重不能算“视觉可用”。
    if (found && key === 'vision') {
      const fk = familyKey(found.name);
      const mm = (models || []).find(m => (m.mmproj || norm(m.name).includes('mmproj')) && familyKey(m.name) === fk);
      if (!fk || !mm) found = null;
    }
    let status = 'missing';
    if (spec.external) status = 'external';
    else if (spec.reuse) status = 'reuse';
    else if (found) status = quantOf(spec.label) && quantOf(found.name) !== quantOf(spec.label) ? 'nearby' : 'installed';
    if (found && key === 'main') mainFound = found;
    if (found && key === 'vision') visionFound = found;
    roles.push({
      key,
      title: ({ main: '主智能体 / 工具路由', coder: '代码子任务', vision: '视觉 / 截图', embedding: '知识库检索', rerank: '检索重排', asr: '语音转写', image: '图片生成', video: '视频生成' })[key] || key,
      label: spec.label,
      why: spec.why || '',
      alt: spec.alt || '',
      cloud: WEB_OPTIONS[key] || '',
      download: spec.download || '',
      downloadUrl: spec.url || downloadUrlFor(spec.label),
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
  // 辅助多模态单独一档：不抢主模型上下文，只在图片没有主 mmproj 或音频输入时启动。
  // 2B Omni 同时吃图片/视频帧/音频，CPU 约 2.2GB 权重；它不是主工具模型，不参与工具调用。
  const auxFound = hasModel(models, ['lfm3-omni-2b'], 'LFM3-Omni-2B Q5_K_M');
  // 专用翻译模型：装了就用专用，没装才由主模型兼职。不能无条件写死成主模型。
  const mtFound = hasModel(models, ['hy-mt3'], 'Hy-MT3-1.8B Q4_K_M');
  const auxMm = (models || []).find(m => m.mmproj && /lfm3-omni-2b/i.test(norm(m.name)));
  roles.push({
    key: 'aux',
    title: '辅助多模态 / 图片语音',
    label: 'LFM3-Omni-2B Q5_K_M + mmproj-bf16',
    why: '2.2B 全模态，同一套权重看图、看视频帧、听音频；CPU 实测可加载，图片 OCR 和中文语音转写都通过。主模型 Qwen3.5 专职工具调用，辅助模型专职媒体理解。',
    alt: '只要中文离线 ASR 可继续用现有 sherpa-onnx Paraformer；要多语言/音频问答再上 Omni。',
    cloud: 'Gemini 3.1 Pro / GPT-5.6 audio',
    download: 'LiquidAI/LFM3-Omni-2B-GGUF · Q5_K_M + mmproj-bf16',
    downloadUrl: 'https://hf-mirror.com/LiquidAI/LFM3-Omni-2B-GGUF',
    status: auxFound ? 'installed' : 'missing',
    found: auxFound ? { path: auxFound.path, name: auxFound.name, size: auxFound.size, mmproj: false } : null,
    shown: modelText(auxFound, 'LFM3-Omni-2B Q5_K_M'),
  });
  if (auxFound) patch.auxModel = auxFound.path;
  if (auxMm) patch.auxMmproj = auxMm.path;

  // 本地重排独立一档：0.6B 带分类头，适合网页/知识库结果相关性排序；
  // 不用 8B 常驻，避免在 16GB 机器上为了重排挤掉主模型。
  const rerankFound = hasModel(models, ['qwen3-reranker-0.6b', 'qwen3_reranker_0.6b'], 'Qwen3-Reranker-0.6B Q8_0');
  roles.push({
    key: 'rerank',
    title: '检索重排',
    label: 'Qwen3-Reranker-0.6B Q8_0',
    why: '带分类头的 0.6B 重排模型，CPU 可直接跑；网页结果先规则召回，再由它按相关性重排，失败自动回退。',
    alt: '不想多占内存时留空，保持规则打分；高配机可换 4B/8B 重排。',
    cloud: 'Cohere Rerank 3.5 / Jina Reranker v3',
    download: 'Qwen/Qwen3-Reranker-0.6B-GGUF · Q8_0（带分类头）',
    downloadUrl: 'https://hf-mirror.com/zhiqian99/Qwen3-Reranker-0.6B-GGUF-llama_cpp',
    status: rerankFound ? 'installed' : 'missing',
    found: rerankFound ? { path: rerankFound.path, name: rerankFound.name, size: rerankFound.size, mmproj: false } : null,
    shown: modelText(rerankFound, 'Qwen3-Reranker-0.6B Q8_0'),
  });
  if (rerankFound) patch.rerankModel = rerankFound.path;

  // 专用子模型建议：能复用主模型/辅助模型时优先复用，避免 16GB 机器同时常驻多份权重；
  // 用户仍可在「设置 → 专用模型」里给每个角色单独指定模型和端口。
  const omni = auxFound;
  const mainVision = !!(mainFound && patch.mmproj);
  const special = [
    {
      key: 'vision', title: '视觉读取', engine: mainVision ? 'main' : (omni ? 'aux' : 'unset'),
      model: mainVision ? (mainFound.name || '') : (omni ? omni.name : ''), mmproj: mainVision ? '主模型 mmproj' : (omni ? 'LFM3-Omni mmproj' : ''),
      status: mainVision || omni ? 'installed' : 'missing', reason: mainVision ? '主模型已有同家族 mmproj，直接看图，少加载一份权重。' : (omni ? '主模型没有 mmproj，复用 LFM3-Omni 读图；也可在专用模型里单独指定。' : '需要视觉模型 + 同家族 mmproj。'),
      downloadUrl: mainVision ? '' : 'https://hf-mirror.com/LiquidAI/LFM3-Omni-2B-GGUF',
    },
    {
      key: 'asr', title: '语音转写', engine: 'auto', model: omni ? omni.name : 'sherpa-onnx Paraformer',
      status: 'installed', reason: 'auto 默认用内置 Paraformer 中文离线模型；要听音乐/多语种可在专用模型里选 LFM3-Omni 或 Qwen3-ASR。',
      downloadUrl: 'https://hf-mirror.com/Qwen/Qwen3-ASR-1.7B',
    },
    {
      key: 'translate', title: '翻译', engine: 'auto',
      model: mtFound ? (mtFound.name || 'Hy-MT3') : (mainFound ? (mainFound.name || '') : '主模型'),
      status: mtFound ? 'installed' : 'reuse',
      reason: mtFound
        ? '已装专用翻译模型，独立端口按需启动：102 语种，术语、格式和指令遵循比主模型兼职稳；GGUF 上下文 8K，长文按段切。'
        : '没装专用翻译模型，暂由主模型兼职；装一份 Hy-MT3-1.8B（1.26GB，102 语种）即可独立翻译，精度更高且不占主模型上下文。',
      downloadUrl: 'https://hf-mirror.com/tencent/Hy-MT3-1.8B-GGUF',
    },
    {
      key: 'rerank', title: '检索重排', engine: rerankFound ? 'rerank' : 'rules', model: rerankFound ? rerankFound.name : '规则打分',
      status: rerankFound ? 'installed' : 'builtin', reason: rerankFound ? '已检测到 0.6B 重排模型；联网检索首次使用时会自动启动独立端口。' : '没有本地重排模型时保持规则打分，不会阻塞检索。',
      downloadUrl: 'https://hf-mirror.com/zhiqian99/Qwen3-Reranker-0.6B-GGUF-llama_cpp',
      found: rerankFound ? { path: rerankFound.path, name: rerankFound.name } : null,
    },
    {
      key: 'music', title: '音乐理解', engine: omni ? 'aux' : 'unset', model: omni ? omni.name : '',
      status: omni ? 'installed' : 'missing', reason: omni ? '复用 LFM3-Omni 听音频；也可在专用模型里单独指定音乐理解模型，互不影响。' : '需要音频多模态模型；本地没有时不会伪造分析结果。',
      downloadUrl: 'https://hf-mirror.com/LiquidAI/LFM3-Omni-2B-GGUF',
    },
    {
      key: 'musicgen', title: '音乐生成', engine: 'local', model: 'audio.cpp · ACE Music / ACE-Step / Stable Audio',
      status: 'external', reason: '本地 audio.cpp 原生推理，不依赖 Python；模型和运行时在专用模型里可选，也可回退到 HTTP 服务。',
      downloadUrl: 'https://hf-mirror.com/audio-cpp/ACE-Music-V1-Flash-GGUF',
    },
    {
      key: 'tts', title: '语音合成', engine: 'auto', model: '本地 audio.cpp Qwen3-TTS / TTS API / Windows SAPI',
      status: 'builtin', reason: 'auto 优先本地 Qwen3-TTS（内置 9 音色，可指令控制），未装模型再走 TTS API，最后回退系统语音；不写死音色。',
      downloadUrl: 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf',
    },
    {
      key: 'imagegen', title: '图片生成', engine: 'auto', model: 'stable-diffusion.cpp / SD WebUI / Pollinations',
      status: 'external', reason: '与视觉读取完全分离；本地扩散、SD WebUI 或在线模型都可单独指定，不占视觉模型槽位。',
      downloadUrl: 'https://hf-mirror.com/black-forest-labs/FLUX.2-dev',
    },
  ];
  patch.visionEngine = mainVision ? 'main' : (omni ? 'aux' : 'auto');
  patch.asrEngine = 'auto';
  patch.translateEngine = 'auto';
  patch.musicEngine = omni ? 'aux' : 'auto';
  patch.ttsEngine = 'auto';
  patch.imageEngine = 'auto';

  // 联网研究规划单独一档：Fathom-Search-4B 是 Qwen3-4B 的 DeepSearch 微调，
  // 只负责把总问题拆成子问题和检索词；汇总仍由主模型做，避免搜索模型不熟中文长文总结。
  const searchFound = hasModel(models, ['fathom-search-4b'], 'Fathom-Search-4B Q5_K_M');
  roles.push({
    key: 'search',
    title: '联网研究 / 拆题',
    label: 'Fathom-Search-4B Q5_K_M',
    why: '基于 Qwen3-4B 的 DeepSearch 微调，专门练长链路检索和证据拆题；实测 /no_think 下能稳定输出中文子问题+检索词 JSON。它只做 planner，reader 和最终汇总仍走主模型。',
    alt: '不想多加载 3GB 时，保持 searchModel 留空，deep_research 自动用主模型拆题。',
    cloud: WEB_OPTIONS.search,
    download: 'FractalAIResearch/Fathom-Search-4B · GGUF Q5_K_M 社区量化',
    downloadUrl: 'https://hf-mirror.com/FractalAIResearch/Fathom-Search-4B',
    status: searchFound ? 'installed' : 'missing',
    found: searchFound ? { path: searchFound.path, name: searchFound.name, size: searchFound.size, mmproj: false } : null,
    shown: modelText(searchFound, 'Fathom-Search-4B Q5_K_M'),
  });
  if (searchFound) patch.searchModel = searchFound.path;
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
    special,
    patch,
    warnings,
    note: '推荐组合是公开模型/榜单给出的目标，不是“只挑已安装文件”；已安装状态只用于提示，不改变推荐。',
  };
}

module.exports = { PROFILES, ROLE_ORDER, advise, detectProfile };
