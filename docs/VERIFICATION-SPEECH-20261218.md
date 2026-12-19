# 本地语音转写 / 合成真实验收（2026-12-18）

## 结论

本机已真实跑通 Qwen3-ASR-1.7B Q8 与 Qwen3-TTS-1.7B CustomVoice Q8，产品接口、工具接口、角色矩阵和打包版设置页都已验证。不是参数契约测试，不是空跑。

已发现并修复一个真实缺陷：`backend=auto` 时 audio.cpp 选择 Vulkan，本机 GT 1010 只有 2GB 显存，加载 1.7B 语音模型会 `ErrorOutOfDeviceMemory`。现在语音链路检测到显存分配失败会自动回退 CPU 重跑，不再让整个功能失败。

## 模型

| 模型 | 文件大小 | SHA256 |
| --- | ---: | --- |
| `qwen3-asr-1.7b-q8_0.gguf` | 2,473,017,600 B | `3bc2462eca3a3a8f56abcd860d0943ffdc0546547dde55a9d08589607d6f3936` |
| `qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf` | 2,817,055,200 B | `c8ac3f94b6e73f137c0e7ecc9270bc8faec7a476ff799b87e48844d1d0987ac3` |
| `qwen3-asr-0.6b-q8_0.gguf` | 1,151,279,968 B | `5c53bbb9a6b2ade85c16c290c560658ca18b78a23c323378528f1f945683fcbe` |

三个文件均按目标字节数和 SHA256 校验通过，没有残留 `.part`。

## ASR 实测

输入：Windows 中文语音 Huihui 生成的 5.39 秒 WAV，转 16k 单声道。

命令：

```text
audiocpp_cli.exe --task asr --family qwen3_asr --model qwen3-asr-1.7b-q8_0.gguf --backend cpu --threads 12 --language zh --audio asr-test-zh-16k.wav --text-out asr-out-zh.txt --metrics
```

结果：

- 文本：`今天天气不错，我们开始测试本地语音识别。`
- 与原文完全一致。
- wall 3099.84 ms，音频 5392.75 ms，RTF 0.5748。
- 峰值 RSS 4780 MB。

产品工具 `audio_transcribe` 走 `engine=local` 再次实测：

- 输出：`今天天气不错，我们开始测试本地语音识别。`
- 引擎：`audio.cpp · qwen3_asr`
- 耗时 6027 ms，5.4 秒音频。

## TTS 实测

命令：

```text
audiocpp_cli.exe --task tts --family qwen3_tts --model qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf --backend cpu --threads 12 --language zh --voice-id serena --text "你好，我是AI码匠。现在开始测试本地中文语音合成。" --out tts-out-zh.wav --metrics
```

结果：

- 输出 222,764 字节，24kHz 单声道 WAV。
- 音频 4640 ms，wall 13138.5 ms，RTF 2.83。
- 峰值 RSS 5905 MB。
- 产品 `media.tts()` 走本地分支再次实测：输出 211,244 字节，引擎识别为 `本地 audio.cpp · qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf`。

## 闭环回转写

把 TTS 输出转 16k 单声道后交给 ASR：

- 原文：`你好，我是AI码匠。现在开始测试本地中文语音合成。`
- 转写：`你好，我是AI麻将，现在开始测试本地中文语音合成。`

除“码匠/麻将”外全部一致。两者同音，TTS 发音本身正确，是 ASR 语言模型按常用词选了“麻将”。这不是链路失败；如果产品要求固定写回品牌名，需要在 ASR 后加可编辑的术语替换表，不应写死。

## 自动回退验证

直接用 `--backend best` 运行 ASR：

```text
ggml_vulkan: Device memory allocation of size 1056517120 failed.
vk::Device::allocateMemory: ErrorOutOfDeviceMemory
audiocpp_cli failed: failed to allocate qwen3_asr.thinker.weights backend weight buffer
```

产品接口 `audioEngine.runSpeech('asr', {asrLocalBackend:'auto'})` 实测返回：

- `ok: true`
- `text: 今天天气不错，我们开始测试本地语音识别。`
- `backend: cpu`
- `fallback: GPU 后端分配失败，已自动回退 CPU`
- 总耗时 5722 ms。

TTS 同样路径实测：`ok: true`，`backend: cpu`，`fallback` 同上，18.1 秒完成。

## 9B 主模型核验

Qwen3.5-9B Q4_K_M 与 mmproj 已完整下载并校验：

- 主模型 5,680,522,464 B，SHA256 `03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8`。
- mmproj 918,166,080 B，SHA256 `f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f`。

本机 CPU、`-ngl 0`、4K 上下文实测：中文提示“请只回答四个字：运行正常”，返回 `运行正常`；生成 3 tokens，3.76 tok/s。能跑，但明显慢于当前 4B Q8，所以本机默认仍保留 4B；目标机可切 9B。

## 角色矩阵与打包版

安装包：`dist\AI码匠-0.3.18-win-x64.exe`，389,848,341 字节，SHA256 `C1CEDE967A18D4AC311131ACC6E73F5E41694E8C31CB50BAB8C1B1F159A58A63`。

打包版 `dist\win-unpacked\AI码匠.exe` 前台打开，设置 → 专用模型：

- 显示 `13 文件就绪`。
- 语音转写：`qwen3-asr-1.7b-q8_0.gguf`，`local · 2.30 GB`，状态“文件就绪”。
- 语音合成：`本地 audio.cpp Qwen3-TTS`，状态“已配置 / 文件就绪”。
- 图片生成：`本地扩散 stable-diffusion.cpp · z_image_turbo-Q4_K.gguf`，状态“文件就绪”。
- 版本 `v0.3.18`。

## 测试

- `node test/audio-engine.test.js`：通过。
- 新增回归断言：`needsCpuFallback` 只对显存分配类错误返回 true；CPU 后端、参数错误、模型损坏不触发回退。
- 全量 `npm test`：40 个脚本全部通过，日志 `tmp/test-0318-final.log`。

## 已知边界

- 本机 GT 1010 2GB 无法承载 1.7B 语音模型的 Vulkan 权重，实际走 CPU；目标机有足够显存时会走 GPU，不需要改配置。
- “AI码匠”与“AI麻将”同音，ASR 可能写成后者；是否加术语替换表待产品决定。
- 0.6B ASR 已下载，但当前默认明确选择 1.7B；0.6B 作为低延迟档，需在设置里手动选。
- CosyVoice3 克隆、词级时间戳、VAD 分块尚未接参数，暂不下载对应模型。
