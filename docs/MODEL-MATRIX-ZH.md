# 中文优先 · 全功能模型搭配（2026-12 版）

原则：中文是主场景，英文是次场景；先看中文提示理解、中文文字渲染、中文语音/歌词，再看英文。
模型不再按固定档位写死，而是由 `core/model-plan.js` 按本机内存/显存预算，从强到弱选第一个装得下的组合。
预算公式：有显存时 `显存×0.9 + 可卸载内存×0.45`；纯 CPU 时 `内存×0.55`。这是推荐估算，不是运行上限。
用户仍可在设置里手动填更大的模型、更长的上下文、更多线程和 GPU 层数。

## 1. 全角色搭配

| 角色 | 首选（按预算自动升档） | 峰值占用 | 备选 | 说明 |
| --- | --- | --- | --- | --- |
| 主智能体 | Qwen3.5-9B Q4/Q8 → Qwen3.6-27B → Qwen3.8-27B → Qwen4-35B-A3B → Qwen3.5-397B-A17B → Kimi-K2.5 | 6GB 起，最高约 480GB | Qwen3.5-4B/2B | 9B 是工具调用分水岭；预算够就继续上 27B/35B/397B，不设上限 |
| 代码子任务 | 复用主模型 → Qwen3.6-27B → Qwen3-Coder-Next 80B-A3B → Qwen3-Coder-480B-A35B | 0–278GB | Qwen2.5-Coder-3B（轻量独立槽） | planner/coder/reviewer 共用独立代码槽，不和主模型抢上下文 |
| 视觉/截图 | LFM3-Omni-2B → Qwen3.5-4B/9B + mmproj → Qwen3.8-27B + mmproj → Qwen3.5-397B + mmproj | 2.6–228GB | Qwen2.5-VL-3B（当前已装） | 必须同时有同家族 mmproj，只有文本权重不算视觉可用 |
| 向量检索 | bge-small-zh → Qwen3-Embedding-0.6B → 4B → 8B → Qwen3-VL-Embedding-8B | 0.3–18GB | Qwen3-VL-Embedding-2B | 多模态知识库用 VL-Embedding；纯文本 0.6B 在线、8B 离线建库 |
| 检索重排 | 规则打分 → Qwen3-Reranker-0.6B → 4B → 8B → Qwen3-VL-Reranker-8B | 1.4–18GB | bge-reranker-v2-m3 | 实时链路 0.6B，批量离线 8B；图文混合用 VL-Reranker |
| 语音转写 | Paraformer → Fun-ASR-Nano 0.8B → Qwen3-ASR-0.6B → Qwen3-ASR-1.7B → Whisper large-v3 | 0.5–3.2GB | SenseVoice-Small | 中文/粤语/方言优先 Qwen3-ASR；多语种会议用 Whisper |
| 语音合成 | Windows SAPI → Piper/MeloTTS → Fun-CosyVoice3-0.5B → IndexTTS2 / Qwen3-TTS / GLM-TTS | 0.3–4GB | OpenAI 兼容 TTS 服务 | CosyVoice3 支持 3 秒零样本克隆、9 语种、18 方言；CPU 可跑但慢 |
| 音乐理解 | LFM3-Omni-2B → Qwen2.5-Omni-3B → Qwen3-Omni-30B-A3B | 2.8–20GB | Whisper + 规则分析 | 曲风、情绪、乐器、结构；听不清的歌词不编造 |
| 音乐生成 | MusicGen-Small → Stable Audio Open → ACE-Step 1.5 2B → ACE-Step 1.5 XL 4B | 1.5–9GB | 外部 HTTP 音乐服务 | ACE-Step 有 audio.cpp GGUF，CPU/CUDA/Metal/Vulkan 都能跑，48kHz 立体声、50+ 语言歌词 |
| 图片生成 | SD1.5 → SDXL → Z-Image Turbo → FLUX.2 klein 4B → FLUX 3 Klein → Qwen-Image-2.1 → FLUX.2 klein 9B → FLUX.2 dev 32B | 2.2–24GB | 在线 FLUX / SD WebUI / Pollinations | 中文提示与中文画面文字优先 Z-Image/Qwen-Image；写实与多参考优先 FLUX.2 |
| 视频生成 | CogVideoX-2B → Wan2.1 T2V-1.3B → HunyuanVideo-1.5 → Wan2.2 TI2V-5B → LTX-2.5 → Wan2.2 T2V-A14B / LTX-2.5 BF16 | 5–80GB | 分镜+ffmpeg / Veo / Sora / Kling | 24GB 档 Wan2.2 5B 可 720P；32GB 档 LTX-2.5 音视频同出；80GB 档 A14B |

## 2. 本机（16GB / 2GB 显存）实际推荐

- 主智能体：Qwen3.5-9B Q4_K_M（已扫描到同族 9B 权重；当前设置仍用 4B Q8，可手动切 9B）
- 代码：复用主模型（当前另装 coder3b 也可）
- 视觉：Qwen3.5-4B + mmproj（当前 Qwen2.5-VL-3B 继续可用；换 3.5 需补 mmproj）
- 向量/重排：Qwen3-Embedding-0.6B / Qwen3-Reranker-0.6B（本机已有 0.6B 重排）
- 语音转写/合成：Qwen3-ASR-1.7B / Fun-CosyVoice3-0.5B（当前仍用 Qwen2.5-Omni 与系统 TTS）
- 音乐理解/生成：Qwen2.5-Omni-3B / ACE-Step 1.5 2B（生成尚未配置）
- 图片：Z-Image Turbo Q4_K（已装，纯 CPU 8 步出图已验证）
- 视频：Wan2.1 T2V-1.3B（8GB 级；本机仍以分镜+ffmpeg 为主）

## 3. 目标机动态升档

| 机器 | 预算约 | 自动选择 |
| --- | --- | --- |
| 16GB 内存 / 无独显 | 8.8GB | 9B Q4、Z-Image、ACE-Step 2B、Wan2.1 1.3B |
| 24GB 显存 / 32GB 内存 | 33GB | Qwen4-35B-A3B Q4、27B 代码、FLUX.2 klein 9B、Wan2.2 5B |
| 80GB 显存 / 128GB 内存 | 127GB | Qwen3.5-397B Q2、Coder-Next 80B Q6、LTX-2.5 |
| 320GB 显存 / 512GB 内存 | 521GB | Kimi-K2.5 Q3、Coder-480B Q4、397B Q4、LTX-2.5 BF16 |
| 512GB 内存 / 无独显 | 281GB | 397B Q4、Coder-480B Q4（CPU 很慢，但不禁止） |

## 4. 图片链路（已实测）

Z-Image Turbo 需要三个文件：

1. 扩散权重：`z_image_turbo-Q4_K.gguf`，3,864,250,304 B
2. 文本编码器：`Qwen3-4B-Instruct-2507-Q4_K_M.gguf`，2,497,281,120 B
3. VAE：`ae.safetensors`，335,304,388 B

设置页对应字段：模型家族 `z-image`、本地模型、文本编码器、VAE、步数 8、CFG 1、宽高 1024、后端 CPU/Vulkan。
中文提示可直接输入；只有 SD1.5/SDXL 才需要先翻译成英文。

## 5. 音频与视频链路

- 转写：Qwen3-ASR-1.7B（中文/粤语/方言）或 Whisper large-v3（多语种）；SenseVoice/Fun-ASR-Nano 做低延迟。
- 配音：Fun-CosyVoice3-0.5B（零样本克隆、9 语种、18 方言）；未配置时回退系统 TTS，不伪造音色。
- 音乐：ACE-Step 1.5 2B/XL，audio.cpp 原生 GGUF；MusicGen/Stable Audio 只作轻量备选。
- 视频：Wan2.2 TI2V-5B（24GB）→ LTX-2.5（32GB，音视频同出）→ Wan2.2 A14B（80GB）；本机继续用分镜+ffmpeg。
- 图片/视频/音乐都是“生成时加载、用完可卸载”，不要求与主模型同时常驻。

## 6. 不写死的东西

- 线程、批大小、上下文、GPU 层数、超时：全部由设置页或自动探测决定。
- 模型选择：按预算动态选，不使用“这台机器只能用轻量模型”的硬编码。
- 下载源：优先 ModelScope / hf-mirror；手机 USB 网络可用于大模型下载。
- 失败处理：加载失败自动回退到下一档，不把失败当成功；下载必须校验大小与 SHA256（已有能力）。
