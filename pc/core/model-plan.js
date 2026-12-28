'use strict';

// 2026-12 最新模型搭配：先按本机可用预算算出“最强可跑”，再给出下一档备选。
// 设计原则：
// 1) 不写死“某档只能用某模型”，候选按能力分排序，预算够就上更强的；
// 2) 显存和内存都算预算，允许 CPU/GPU 混合卸载，不把机器分成固定档；
// 3) 每个角色都有本地候选，也保留云端/外部作为质量上限；
// 4) memGB 是“权重 + 常用上下文 + 运行时”的峰值估算，不是硬限制，用户仍可手动改线程/上下文/GPU 层数。

const ROLE_DEFS = [
  {
    key: 'main',
    title: '主智能体 / 工具路由',
    candidates: [
      { label: 'Qwen3.5-2B Q8_0', match: ['qwen3.5-2b'], params: '2B', memGB: 2.4, minRamGB: 8, score: 20, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3.5-2B-GGUF', why: '低配/应急路由，工具调用够用但复杂任务容易漏步骤。' },
      { label: 'Qwen3.5-4B Q8_0', match: ['qwen3.5-4b'], params: '4B', memGB: 4.6, minRamGB: 12, score: 40, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3.5-4B-GGUF', why: '4B 原生多模态，速度快；BFCL-V4 约 50%，复杂工具链不如 9B。' },
      { label: 'Qwen3.5-9B Q4_K_M', match: ['qwen3.5-9b'], params: '9B', memGB: 6.0, minRamGB: 12, score: 85, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF', why: '9B 是工具调用分水岭：BFCL-V4 66.1%、TAU2 79.1%，Q4 约 5.7GB，16GB 内存可跑。' },
      { label: 'Qwen3.5-9B Q8_0', match: ['qwen3.5-9b'], params: '9B', memGB: 10.2, minRamGB: 20, score: 90, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF', why: '9B Q8 比 Q4 更稳，32GB 内存可留长上下文和视觉投影。' },
      { label: 'Qwen3.6-27B Q4_K_M', match: ['qwen3.6-27b'], params: '27B', memGB: 17.5, minRamGB: 24, score: 260, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF', why: '27B 的复杂规划与代码审阅明显强于 9B；Q4 约 16.8GB，24GB 级显存可跑。' },
      { label: 'Qwen3.8-27B Q8_0', match: ['qwen3.8-27b'], params: '27B', memGB: 29.0, minRamGB: 40, score: 285, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3.8-27B-GGUF', why: '2026-08 的 27B 更新版，通用、代码与视觉更均衡；Q8 适合 40GB 以上预算。' },
      { label: 'Qwen4-35B-A3B Q4_K_M', match: ['qwen4-35b'], params: '35B-A3B', memGB: 21.0, minRamGB: 28, score: 340, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://modelscope.cn/models?name=Qwen4-35B-A3B', why: '2026-12 新一代 MoE，3B 激活，工具调用吞吐接近 9B、能力接近 27B；1M 上下文。' },
      { label: 'Qwen4-35B-A3B Q8_0', match: ['qwen4-35b'], params: '35B-A3B', memGB: 38.0, minRamGB: 48, score: 350, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://modelscope.cn/models?name=Qwen4-35B-A3B', why: 'Q8 进一步降量化损失，48GB 内存或 32GB 显存可常驻。' },
      { label: 'Qwen3.5-397B-A17B Q2_K', match: ['qwen3.5-397b'], params: '397B-A17B', memGB: 118.0, minRamGB: 128, score: 390, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.5-397B-A17B-GGUF', why: '397B 总参 / 17B 激活，Q2 约 118GB；80GB 显存 + 大内存可混合卸载，接近云端旗舰。' },
      { label: 'Qwen3.5-397B-A17B Q4_K_M', match: ['qwen3.5-397b'], params: '397B-A17B', memGB: 225.0, minRamGB: 256, score: 400, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.5-397B-A17B-GGUF', why: 'Q4 约 220GB，160GB 显存 + 256GB 内存可常驻；长上下文和复杂规划的上限。' },
      { label: 'Kimi-K2.5 UD-Q3_K_XL', match: ['kimi-k2.5'], params: '1T-A32B', memGB: 480.0, minRamGB: 512, score: 500, runtime: 'llama.cpp', license: 'Modified MIT', url: 'https://hf-mirror.com/unsloth/Kimi-K2.5-GGUF', why: '超大 MoE 的低比特量化，320GB 显存 + 512GB 内存可跑；适合不设性能上限的目标机。' },
    ],
  },
  {
    key: 'coder',
    title: '代码子任务（planner / coder / reviewer）',
    candidates: [
      { label: '复用主模型', match: [], params: '—', memGB: 0, minRamGB: 8, score: 10, runtime: 'reuse', license: '—', url: '', why: '代码任务不重时复用主模型，避免同时常驻两份权重。' },
      { label: 'Qwen3.6-27B Q6_K', match: ['qwen3.6-27b'], params: '27B', memGB: 23.0, minRamGB: 32, score: 265, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF', why: 'SWE-bench Verified 77.2、Terminal-Bench 2.0 59.3；Q6 约 22GB，适合 32GB 预算。' },
      { label: 'Qwen3.6-27B Q8_0', match: ['qwen3.6-27b'], params: '27B', memGB: 30.0, minRamGB: 48, score: 275, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF', why: 'Q8 减少量化损失，48GB 以上预算的日常代码主力。' },
      { label: 'Qwen3-Coder-Next 80B-A3B Q4_K_M', match: ['qwen3-coder-next'], params: '80B-A3B', memGB: 46.0, minRamGB: 64, score: 600, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3-Coder-Next-GGUF', why: '80B 总参 / 3B 激活，Q4 约 45GB；仓库级多文件修改比 27B 稳。' },
      { label: 'Qwen3-Coder-Next 80B-A3B Q6_K', match: ['qwen3-coder-next'], params: '80B-A3B', memGB: 61.0, minRamGB: 96, score: 620, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3-Coder-Next-GGUF', why: 'Q6 约 60GB，80GB 显存可常驻；长仓库修复的首选本地档。' },
      { label: 'Qwen3-Coder-480B-A35B Q2_K', match: ['qwen3-coder-480b'], params: '480B-A35B', memGB: 142.0, minRamGB: 192, score: 780, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3-Coder-480B-A35B-Instruct-GGUF', why: '480B 总参 / 35B 激活，Q2 约 140GB；160GB 级显存可跑，仓库级修复接近云端。' },
      { label: 'Qwen3-Coder-480B-A35B Q4_K_XL', match: ['qwen3-coder-480b'], params: '480B-A35B', memGB: 278.0, minRamGB: 320, score: 800, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3-Coder-480B-A35B-Instruct-GGUF', why: 'Q4 约 276GB，320GB 显存可常驻；不设性能上限时的本地上限。' },
    ],
  },
  {
    key: 'vision',
    title: '视觉 / 截图 / 视频帧',
    candidates: [
      { label: 'LFM3-Omni-2B Q5_K_M + mmproj', match: ['lfm3-omni-2b'], params: '2B', memGB: 2.6, minRamGB: 8, score: 20, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/LiquidAI/LFM3-Omni-2B-GGUF', why: '轻量全模态，CPU 可跑，适合只有 8GB 内存的机器做 OCR/语音兜底。' },
      { label: 'Qwen3.5-4B + mmproj', match: ['qwen3.5-4b'], params: '4B', memGB: 5.2, minRamGB: 12, score: 40, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3.5-4B-GGUF', why: '4B 原生视觉，适合低配机读截图；细节 OCR 不如 9B。' },
      { label: 'Qwen3.5-9B Q4 + mmproj-BF16', match: ['qwen3.5-9b'], params: '9B', memGB: 7.5, minRamGB: 16, score: 90, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF', why: 'OCRBench 89.2、VideoMME 84.5；Q4 权重加 mmproj 约 7.5GB，16GB 内存可跑。' },
      { label: 'Qwen3.5-9B + mmproj-BF16', match: ['qwen3.5-9b'], params: '9B', memGB: 11.2, minRamGB: 20, score: 95, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.5-9B-GGUF', why: 'Q8 主模型 + 同家族 mmproj，OCR 和长截图更稳。' },
      { label: 'Qwen3.8-27B + mmproj', match: ['qwen3.8-27b'], params: '27B', memGB: 31.0, minRamGB: 48, score: 280, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3.8-27B-GGUF', why: '27B 原生视觉，长截图、多图对比和视频帧理解明显强于 9B；需同家族 mmproj。' },
      { label: 'Qwen3.5-397B + mmproj', match: ['qwen3.5-397b'], params: '397B-A17B', memGB: 228.0, minRamGB: 256, score: 400, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/unsloth/Qwen3.5-397B-A17B-GGUF', why: '超大 MoE 的多模态上限，适合长视频与复杂图表；普通 OCR 用 9B 更快。' },
    ],
  },
  {
    key: 'embedding',
    title: '知识库 / 代码检索（向量）',
    candidates: [
      { label: 'bge-small-zh-v1.5', match: ['bge-small-zh'], params: '0.1B', memGB: 0.3, minRamGB: 4, score: 5, runtime: 'llama.cpp', license: 'MIT', url: 'https://hf-mirror.com/BAAI/bge-small-zh-v1.5', why: '极轻量中文嵌入，旧机器兜底；语义能力有限。' },
      { label: 'Qwen3-Embedding-0.6B Q8_0', match: ['qwen3-embedding-0.6b'], params: '0.6B', memGB: 1.4, minRamGB: 6, score: 60, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3-Embedding-0.6B-GGUF', why: 'MTEB 多语第一梯队，0.6B 在 CPU 上延迟低，适合在线召回。' },
      { label: 'Qwen3-Embedding-4B Q8_0', match: ['qwen3-embedding-4b'], params: '4B', memGB: 8.5, minRamGB: 24, score: 400, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3-Embedding-4B-GGUF', why: '代码/中文检索明显强于 0.6B，适合离线建库。' },
      { label: 'Qwen3-Embedding-8B Q8_0', match: ['qwen3-embedding-8b'], params: '8B', memGB: 17.0, minRamGB: 40, score: 800, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3-Embedding-8B-GGUF', why: '文本嵌入质量上限，适合大批量建库；在线召回仍可切 0.6B 降延迟。' },
      { label: 'Qwen3-VL-Embedding-8B', match: ['qwen3-vl-embedding'], params: '8B', memGB: 18.0, minRamGB: 32, score: 850, runtime: 'python/http', license: 'Apache 2.0', url: 'https://modelscope.cn/models/Qwen/Qwen3-VL-Embedding-2B', why: '统一文本/图片/截图/视频向量，适合多模态知识库；8B 质量最好，2B 更轻。' },
    ],
  },
  {
    key: 'rerank',
    title: '检索重排',
    candidates: [
      { label: '规则打分', match: [], params: '—', memGB: 0, minRamGB: 2, score: 1, runtime: 'builtin', license: '—', url: '', why: '不加载模型时的兜底，按关键词、标题和来源权重排序。' },
      { label: 'bge-reranker-v2-m3', match: ['bge-reranker-v2-m3'], params: '0.6B', memGB: 1.0, minRamGB: 6, score: 6, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/BAAI/bge-reranker-v2-m3', why: '轻量多语重排，CPU 可跑；中文代码混合场景不如 Qwen3。' },
      { label: 'Qwen3-Reranker-0.6B Q8_0', match: ['qwen3-reranker-0.6b'], params: '0.6B', memGB: 1.4, minRamGB: 6, score: 60, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/zhiqian99/Qwen3-Reranker-0.6B-GGUF-llama_cpp', why: '带分类头，CPU 可跑；网页/知识库结果相关性排序够用。' },
      { label: 'Qwen3-Reranker-4B Q8_0', match: ['qwen3-reranker-4b'], params: '4B', memGB: 8.5, minRamGB: 24, score: 400, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/mradermacher/Qwen3-Reranker-4B-GGUF', why: '批量重排质量明显提升，适合 16GB 以上预算。' },
      { label: 'Qwen3-Reranker-8B Q8_0', match: ['qwen3-reranker-8b'], params: '8B', memGB: 17.0, minRamGB: 40, score: 800, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/ebasking/Qwen3-Reranker-8B-GGUF-llama_cpp', why: '大知识库/代码库的高精度重排；实时链路可回退 0.6B。' },
      { label: 'Qwen3-VL-Reranker-8B', match: ['qwen3-vl-reranker'], params: '8B', memGB: 18.0, minRamGB: 32, score: 850, runtime: 'python/http', license: 'Apache 2.0', url: 'https://modelscope.cn/models/Qwen/Qwen3-VL-Embedding-2B', why: '图文/视频混合结果重排，适合多模态检索流水线。' },
    ],
  },
  {
    key: 'asr',
    title: '语音转写',
    candidates: [
      { label: 'Paraformer 中文离线', match: ['paraformer'], params: '0.2B', memGB: 0.5, minRamGB: 4, score: 5, runtime: 'sherpa-onnx', license: 'Apache 2.0', url: '', why: '内置中文离线转写，启动快；方言与中英混说弱。' },
      { label: 'Fun-ASR-Nano 0.8B', match: ['fun-asr-nano'], params: '0.8B', memGB: 1.2, minRamGB: 8, score: 80, runtime: 'python/http', license: 'Apache 2.0', url: 'https://modelscope.cn/models/FunAudioLLM/Fun-ASR-Nano', why: '通义百聆轻量 ASR，中文短音频成本低，适合实时字幕。' },
      { label: 'Qwen3-ASR-0.6B', match: ['qwen3-asr-0.6b'], params: '0.6B', memGB: 1.2, minRamGB: 8, score: 120, runtime: 'audio.cpp', license: 'Apache 2.0', url: 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf', why: '低延迟流式转写，适合实时字幕；复杂音频换 1.7B。' },
      { label: 'Qwen3-ASR-1.7B', match: ['qwen3-asr-1.7b'], params: '1.7B', memGB: 2.8, minRamGB: 12, score: 240, runtime: 'audio.cpp', license: 'Apache 2.0', url: 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf', why: '52 语种与方言，中文/粤语领先，支持流式与歌唱转写；audio.cpp 原生 GGUF，无 Python 依赖。' },
      { label: 'Whisper large-v3', match: ['whisper-large-v3'], params: '1.5B', memGB: 3.2, minRamGB: 12, score: 200, runtime: 'whisper.cpp', license: 'MIT', url: 'https://hf-mirror.com/openai/whisper-large-v3', why: '多语种稳定，英文与噪声会议强；中文方言不如 Qwen3-ASR。' },
    ],
  },
  {
    key: 'tts',
    title: '语音合成',
    candidates: [
      { label: 'Windows SAPI', match: [], params: '—', memGB: 0.1, minRamGB: 2, score: 1, runtime: 'builtin', license: '系统自带', url: '', why: '零配置离线兜底，音色受系统限制。' },
      { label: 'Piper', match: ['piper'], params: '0.1B', memGB: 0.3, minRamGB: 4, score: 10, runtime: 'piper', license: 'MIT', url: 'https://github.com/rhasspy/piper', why: '极轻量离线 TTS，CPU 实时；音色自然度一般。' },
      { label: 'MeloTTS', match: ['melotts'], params: '0.1B', memGB: 0.6, minRamGB: 6, score: 20, runtime: 'python/http', license: 'MIT', url: 'https://github.com/myshell-ai/MeloTTS', why: '中英混读、CPU 可跑；情感和克隆能力弱。' },
      { label: 'Fun-CosyVoice3-0.5B', match: ['cosyvoice'], params: '0.5B', memGB: 2.2, minRamGB: 12, score: 235, runtime: 'audio.cpp', license: 'Apache 2.0', url: 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf', why: '3 秒参考音频零样本克隆，9 语种 + 18 方言，中文自然度第一梯队；audio.cpp 原生 GGUF，CPU/GPU 均可。' },
      { label: 'IndexTTS2', match: ['indextts'], params: '1.5B', memGB: 3.5, minRamGB: 16, score: 220, runtime: 'python/http', license: 'Apache 2.0', url: 'https://github.com/index-tts/index-tts', why: '情感与时长控制强，适合有声书/短剧配音；部署比 CosyVoice 重。' },
      { label: 'Qwen3-TTS 1.7B CustomVoice', match: ['qwen3-tts'], params: '1.7B', memGB: 3.2, minRamGB: 12, score: 245, runtime: 'audio.cpp', license: 'Apache 2.0', url: 'https://modelscope.cn/models/audio-cpp/audio.cpp-gguf', why: '9 个内置音色，中文自然、可指令控制语气；audio.cpp 原生 GGUF，无参考音频也能直接合成。' },
      { label: 'GLM-TTS', match: ['glm-tts'], params: '1.5B', memGB: 3.8, minRamGB: 16, score: 205, runtime: 'python/http', license: 'MIT', url: 'https://github.com/THUDM/GLM-TTS', why: '中文韵律自然，支持零样本克隆；生态与工具链少于 CosyVoice。' },
    ],
  },
  {
    key: 'translate',
    title: '翻译',
    candidates: [
      { label: '复用主模型', match: [], params: '—', memGB: 0, minRamGB: 8, score: 5, runtime: 'reuse', license: '—', url: '', why: '没配专用翻译模型时的兜底：由主模型顺带翻译，长文和术语一致性都不如专用模型。' },
      { label: 'Hy-MT3-1.8B Q4_K_M', match: ['hy-mt3-1.8b'], params: '1.8B', memGB: 1.8, minRamGB: 8, score: 120, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/tencent/Hy-MT3-1.8B-GGUF', why: '102 语种专用翻译，通用翻译 75.05 分；1.26GB，低配机和手机都能跑。GGUF 上下文固定 8K，长文必须分段。' },
      { label: 'Hy-MT3-7B Q4_K_M', match: ['hy-mt3-7b'], params: '7B', memGB: 5.4, minRamGB: 16, score: 260, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/tencent/Hy-MT3-7B-GGUF', why: '通用翻译 86.12 分，比 1.8B 高 11 分，术语与长句更稳；4.79GB，16GB 内存可跑。' },
      { label: 'Hy-MT3-30B-A3B Q4_K_M', match: ['hy-mt3-30b'], params: '30B-A3B', memGB: 19.5, minRamGB: 32, score: 400, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/tencent/Hy-MT3-30B-A3B-GGUF', why: '总参 30B 只激活 3B，通用翻译 88.50 分，官方口径非思考模式综合最佳；18.15GB，32GB 内存可常驻，速度接近小模型。' },
    ],
  },
  {
    key: 'music',
    title: '音乐理解 / 音频分析',
    candidates: [
      { label: 'LFM3-Omni-2B Q5_K_M + mmproj', match: ['lfm3-omni-2b'], params: '2B', memGB: 2.8, minRamGB: 8, score: 20, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/LiquidAI/LFM3-Omni-2B-GGUF', why: '轻量全模态，能听音频并描述氛围/结构，适合本机兜底。' },
      { label: 'Qwen2.5-Omni-3B Q4_K_M', match: ['qwen2.5-omni-3b'], params: '3B', memGB: 3.2, minRamGB: 12, score: 40, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen2.5-Omni-3B-GGUF', why: '音频/图像/文本统一理解，当前项目已装；音乐结构分析比 2B 稳。' },
      { label: 'MOSS-Music-8B-Instruct', match: ['moss-music'], params: '9.1B', memGB: 10.5, minRamGB: 16, score: 320, runtime: 'python/http', license: '待核实', url: 'https://hf-mirror.com/OpenMOSS-Team/MOSS-Music-8B-Instruct', why: '专攻音乐理解：歌词识别平均错误率 15.88%，低于 Gemini-3.1-Pro 的 22.87%；能分析曲式、和弦、调式与时长时间戳。只有 PyTorch 权重，需要 Python 环境，不是 GGUF。' },
      { label: 'Qwen3-Omni-30B-A3B Q4_K_M', match: ['qwen3-omni-30b'], params: '30B-A3B', memGB: 20.0, minRamGB: 32, score: 300, runtime: 'llama.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen3-Omni-30B-A3B-GGUF', why: '音频理解上限，能分析曲风、乐器、结构与情绪；适合高配机做音乐分析。' },
    ],
  },
  {
    key: 'musicgen',
    title: '音乐生成',
    candidates: [
      { label: 'MusicGen-Small', match: ['musicgen-small'], params: '0.3B', memGB: 1.5, minRamGB: 8, score: 20, runtime: 'python/http', license: 'CC-BY-NC 4.0', url: 'https://github.com/facebookresearch/audiocraft', why: '最轻的本地音乐生成，CPU 可跑；质量与时长有限，且非商用。' },
      { label: 'Stable Audio Open', match: ['stable-audio-open'], params: '1.1B', memGB: 4.0, minRamGB: 12, score: 40, runtime: 'python/http', license: 'Stability AI Community', url: 'https://hf-mirror.com/stabilityai/stable-audio-open-1.0', why: '音效与环境声强，适合短片配乐；人声与长曲式弱。' },
      { label: 'ACE-Step 1.5 2B', match: ['ace-step', 'acestep'], params: '2B', memGB: 4.5, minRamGB: 12, score: 200, runtime: 'audio.cpp', license: 'MIT', url: 'https://hf-mirror.com/audio-cpp/audio.cpp-gguf', why: 'audio.cpp 原生 GGUF，CPU/CUDA/Metal/Vulkan 都能跑；48kHz 立体声，10 秒到数分钟。' },
      { label: 'ACE-Step 1.5 XL 4B', match: ['ace-step', 'acestep'], params: '4B', memGB: 9.0, minRamGB: 24, score: 400, runtime: 'audio.cpp', license: 'MIT', url: 'https://hf-mirror.com/audio-cpp/audio.cpp-gguf', why: 'XL 4B 质量更高，50+ 语言歌词；官方口径 12GB 显存可卸载跑，CPU 也可用但慢。' },
    ],
  },
  {
    key: 'image',
    title: '图片生成',
    candidates: [
      { label: 'SD1.5 Q4_1', match: ['stable-diffusion-v1-5', 'sd1.5'], params: '0.9B', memGB: 2.2, minRamGB: 8, minVramGB: 0, score: 10, runtime: 'sd.cpp', license: 'CreativeML OpenRAIL-M', url: 'https://modelscope.cn/models/gpustack/stable-diffusion-v1-5-GGUF', why: '最快、最省，但中文提示词基本不可用；只建议英文草稿。' },
      { label: 'SDXL 1.0', match: ['sdxl'], params: '3.5B', memGB: 7.0, minRamGB: 16, minVramGB: 6, score: 30, runtime: 'sd.cpp', license: 'CreativeML OpenRAIL++-M', url: 'https://hf-mirror.com/stabilityai/stable-diffusion-xl-base-1.0', why: '生态成熟、风格多；中文提示和中文文字渲染弱。' },
      { label: 'Z-Image Turbo Q4_K（中英双语）', match: ['z_image_turbo', 'z-image'], params: '6B', memGB: 7.0, minRamGB: 12, minVramGB: 0, score: 60, runtime: 'sd.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/leejet/Z-Image-Turbo-GGUF', why: '8 步出图，中文提示和中文画面文字原生支持；纯 CPU 也能跑 512，1024 慢但可等。' },
      { label: 'FLUX.2 klein 4B', match: ['flux2-klein-4b', 'flux.2-klein-4b'], params: '4B', memGB: 13.0, minRamGB: 24, minVramGB: 10, score: 80, runtime: 'python/http', license: 'Apache 2.0', url: 'https://hf-mirror.com/black-forest-labs/FLUX.2-klein-4B', why: '消费级显卡就能跑的写实/编辑模型，英文文字排版强；中文文字仍不如 Z-Image/Qwen-Image。' },
      { label: 'FLUX 3 Klein 5.6B', match: ['flux3-klein', 'flux.3-klein'], params: '5.6B', memGB: 9.0, minRamGB: 24, minVramGB: 8, score: 90, runtime: 'python/http', license: 'FLUX Kommunity', url: 'https://huggingface.co/models?search=FLUX.3%20Klein', why: '2026 下半年新档，INT8 约 8GB 显存；多参考图和编辑能力比 klein 4B 强，授权需按版本确认。' },
      { label: 'Qwen-Image-2.1', match: ['qwen-image'], params: '20B', memGB: 16.0, minRamGB: 32, minVramGB: 12, score: 100, runtime: 'sd.cpp', license: 'Apache 2.0', url: 'https://hf-mirror.com/Qwen/Qwen-Image-2.1', why: '中文长文字、海报和透明图层最强；20B 需要 16GB 级显存或大内存卸载。' },
      { label: 'FLUX.2 klein 9B', match: ['flux2-klein-9b', 'flux.2-klein-9b'], params: '9B', memGB: 18.0, minRamGB: 32, minVramGB: 12, score: 110, runtime: 'python/http', license: 'FLUX Non-Commercial', url: 'https://hf-mirror.com/black-forest-labs/FLUX.2-klein-9B', why: '质量接近 dev、速度快；非商用授权，商用时换 klein 4B 或 Qwen-Image。' },
      { label: 'FLUX.2 dev 32B Q4', match: ['flux2-dev', 'flux.2-dev'], params: '32B', memGB: 24.0, minRamGB: 48, minVramGB: 20, score: 150, runtime: 'python/http', license: 'FLUX Non-Commercial', url: 'https://hf-mirror.com/black-forest-labs/FLUX.2-dev', why: '写实、多参考一致性最好；Q4 约 19GB，24GB 显存可跑，授权为非商用。' },
    ],
  },
  {
    key: 'video',
    title: '视频生成',
    candidates: [
      { label: 'Wan2.1 T2V-1.3B GGUF', match: ['wan2.1-t2v-1.3b', 'wan2.1-1.3b'], params: '1.3B', memGB: 5.5, minRamGB: 12, minVramGB: 0, score: 30, runtime: 'sd.cpp', license: 'Apache 2.0', url: 'https://modelscope.cn/models/calcuis/wan-gguf', why: '最低门槛的本地文生视频扩散，Q8 权重 + VAE + UMT5 Q4 共 5.12GB；CPU 可跑 256/480P 短片，目标机可用 Vulkan/CUDA。' },
      { label: 'CogVideoX-2B', match: ['cogvideox-2b'], params: '2B', memGB: 5.0, minRamGB: 12, minVramGB: 4, score: 20, runtime: 'python/http', license: 'Apache 2.0', url: 'https://hf-mirror.com/THUDM/CogVideoX-2b', why: '老一代轻量视频模型，优化后可 4-5GB 显存；中文提示与一致性一般。' },
      { label: 'HunyuanVideo-1.5（14GB 可 offload）', match: ['hunyuanvideo-1.5', 'hunyuanvideo1.5'], params: '13B', memGB: 15.0, minRamGB: 32, minVramGB: 10, score: 100, runtime: 'python/http', license: 'Tencent Hunyuan Community', url: 'https://hf-mirror.com/tencent/HunyuanVideo-1.5', why: '官方口径 14GB 显存 + offload 可跑，画质与运动稳定性好；许可有人数/地区限制。' },
      { label: 'Wan2.2 TI2V-5B', match: ['wan2.2-ti2v-5b', 'wan2.2-5b'], params: '5B', memGB: 24.0, minRamGB: 32, minVramGB: 20, score: 150, runtime: 'python/http', license: 'Apache 2.0', url: 'https://hf-mirror.com/Wan-AI/Wan2.2-TI2V-5B', why: '24GB 显存可跑 720P 5 秒，中文提示友好；文生/图生视频同一套权重。' },
      { label: 'LTX-2.5（32GB+）', match: ['ltx-2.5', 'ltx2.5'], params: '22B', memGB: 34.0, minRamGB: 48, minVramGB: 28, score: 180, runtime: 'python/http', license: 'LTX-2.x Community', url: 'https://hf-mirror.com/Lightricks/LTX-2.5', why: '唯一原生同步音视频的开源档，32GB 起；社区授权对营收有门槛。' },
      { label: 'Wan2.2 T2V-A14B', match: ['wan2.2-t2v-a14b', 'wan2.2-14b'], params: '27B-A14B', memGB: 80.0, minRamGB: 96, minVramGB: 70, score: 300, runtime: 'python/http', license: 'Apache 2.0', url: 'https://hf-mirror.com/Wan-AI/Wan2.2-T2V-A14B', why: '80GB 单卡口径，画质与镜头语言最强的一档；支持多卡/卸载时按实际显存调。' },
      { label: 'LTX-2.5 BF16（80GB）', match: ['ltx-2.5', 'ltx2.5'], params: '22B', memGB: 80.0, minRamGB: 128, minVramGB: 70, score: 320, runtime: 'python/http', license: 'LTX-2.x Community', url: 'https://hf-mirror.com/Lightricks/LTX-2.5', why: 'BF16 全精度 + 音视频同步，80GB 级工作站；适合作为本地视频质量上限。' },
    ],
  },
];

function num(v, d) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function norm(s) { return String(s || '').toLowerCase().replace(/\\/g, '/').replace(/_/g, '-'); }

// 可用预算：有显存时按“显存 90% + 可卸载内存 45%”估算；纯 CPU 按内存 55%。
// 这是推荐用的估算，不是运行限制；真正的线程/上下文/GPU 层数仍由设置决定。
function memoryBudget(ramGB, vramGB) {
  const ram = Math.max(0, num(ramGB, 0));
  const vram = Math.max(0, num(vramGB, 0));
  if (vram > 0) return Math.max(ram * 0.55, vram * 0.9 + Math.max(0, ram - 6) * 0.45);
  return ram * 0.55;
}

function detectTier(ramGB, vramGB) {
  const vram = num(vramGB, 0);
  if (vram >= 300) return '320GB+ 显存 / 512GB 内存（不限性能）';
  if (vram >= 140) return '160GB 显存 / 256GB 内存（大工作站）';
  if (vram >= 70) return '80GB 显存 / 128GB 内存（工作站）';
  if (vram >= 44) return '48GB 显存 / 64GB+ 内存（高性能）';
  if (vram >= 30) return '32GB 显存 / 64GB 内存';
  if (vram >= 22) return '24GB 显存 / 32GB+ 内存';
  if (vram >= 11) return '16GB 显存 / 32GB 内存';
  if (vram >= 5) return '8GB 显存 / 16GB 内存';
  if (num(ramGB, 0) >= 28) return 'CPU / 32GB 内存';
  return 'CPU / 16GB 内存';
}

function findInstalled(models, c) {
  if (!c.match || !c.match.length) return null;
  const list = (models || []).filter(m => !m.mmproj);
  return list.find(m => c.match.some(p => norm(m.name).includes(norm(p)))) || null;
}

function fits(c, budget, ram, vram) {
  if (c.memGB <= 0) return false;
  if (c.memGB > budget * 1.04) return false;
  if (ram > 0 && c.minRamGB > ram) return false;
  // 显存门槛只对必须整卡加载的模型生效；llama.cpp 允许部分卸载，所以主模型不设硬门槛。
  if (vram > 0 && c.minVramGB && c.minVramGB > vram * 1.05) return false;
  return true;
}

function pickRole(def, budget, ram, vram, models) {
  const sorted = def.candidates.slice().sort((a, b) => b.score - a.score);
  const usable = sorted.filter(c => fits(c, budget, ram, vram));
  const chosen = usable[0] || sorted[sorted.length - 1];
  const installed = findInstalled(models, chosen);
  let status;
  if (chosen.runtime === 'reuse') status = 'reuse';
  else if (chosen.runtime === 'builtin') status = 'builtin';
  else if (def.key === 'vision') {
    // 视觉必须同时有同家族 mmproj；只有主模型权重不算“视觉可用”。
    const mm = (models || []).find(m => m.mmproj && /qwen3\.5-4b|mmproj-f16/i.test(norm(m.name)));
    status = installed && mm ? 'installed' : 'missing';
  } else status = installed ? 'installed' : 'missing';
  const alt = sorted.find(c => c !== chosen && c.score < chosen.score);
  return {
    key: def.key,
    title: def.title,
    label: chosen.label,
    params: chosen.params,
    memGB: chosen.memGB,
    runtime: chosen.runtime,
    license: chosen.license,
    why: chosen.why,
    status,
    found: installed ? { path: installed.path, name: installed.name, size: installed.size } : null,
    shown: installed ? installed.name : chosen.label,
    download: chosen.runtime === 'reuse' || chosen.runtime === 'builtin' ? '' : chosen.label,
    downloadUrl: chosen.url || '',
    alt: alt ? alt.label + '（' + alt.memGB + 'GB，' + alt.runtime + '）' : '',
    altWhy: alt ? alt.why : '',
  };
}

function build(opts) {
  const o = opts || {};
  const hardware = o.hardware || {};
  const gpu = o.gpu || null;
  const models = o.models || [];
  const ram = num(hardware.memGB, 16);
  const vram = num(gpu && gpu.vramGB, 0);
  const budget = memoryBudget(ram, vram);
  const roles = ROLE_DEFS.map(def => pickRole(def, budget, ram, vram, models));
  return {
    ok: true,
    version: '2026-12',
    hardware: { cpu: hardware.cpu || '', memGB: ram, gpu: gpu ? gpu.name : '', vramGB: vram },
    tier: detectTier(ram, vram),
    budgetGB: Math.round(budget * 10) / 10,
    roles,
    note: '按“显存 90% + 可卸载内存 45%”估算可用预算，从强到弱选第一个装得下的模型；不做性能上限。实际内存更大时，可在设置里手动换更高量化或更大模型。',
    sources: [
      'https://qwen.moe/',
      'https://crystal-method.com/blog/qwen-differences/',
      'https://ollama.com/blog/image-generation',
      'https://ltx.io/blog/open-source-video-api-alternatives',
      'https://view.inews.qq.com/a/20251215A05PX600',
      'https://sunwood-ai-labs.github.io/ace-step-forge/en/INSTALL.html',
    ],
  };
}

module.exports = { ROLE_DEFS, build, memoryBudget, detectTier };
