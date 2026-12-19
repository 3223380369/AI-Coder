# AI码匠后续下载计划

更新时间：2026-12-18
适用范围：Windows 主程序 0.3.18 之后；模型统一放 `D:\codeagent\dl`，不塞进安装包。

## 结论

当前真正卡住 0.3.18 验收的只有两个文件，合计 4.93 GiB，已经下了 0.59 GiB，**还差 4.34 GiB**：

- Qwen3-ASR-1.7B Q8：还差 1.98 GiB
- Qwen3-TTS-1.7B CustomVoice Q8：还差 2.36 GiB

这两个下完并通过 SHA256，就可以做真实中文语音闭环。其余模型按“代码已支持”和“目标机档位”分批下，不一次囤完。

## 一、现在必须下（P0）

| 文件 | 用途 | 总大小 | 当前进度 | 目标路径 |
| --- | --- | ---: | ---: | --- |
| `qwen3-asr-1.7b-q8_0.gguf` | 中文/方言转写，30 语种 | 2.30 GiB | 13.9% | `D:\codeagent\dl\asr\` |
| `qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf` | 中文语音合成，9 个内置音色 | 2.62 GiB | 10.0% | `D:\codeagent\dl\tts\` |

下载根地址：

`https://modelscope.cn/models/audio-cpp/audio.cpp-gguf/resolve/master/`

相对路径：

- `Qwen3-ASR-1.7B-GGUF/qwen3-asr-1.7b-q8_0.gguf`
- `Qwen3-TTS-12Hz-1.7B-CustomVoice-GGUF/qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf`

这两个是原模型，不用 0.6B 替代。0.6B 只作为后续低延迟档，不承担本次验收。

## 二、代码已经支持，下载后能直接用（P1）

| 文件 | 用途 | 大小 | 说明 |
| --- | --- | ---: | --- |
| `qwen3-asr-0.6b-q8_0.gguf` | 实时字幕、短音频快速转写 | 1.07 GiB | 与 1.7B 同家族，设置里手动选 0.6B 即可 |
| `ace-step-1.5-turbo-q8_0.gguf` | 更高质量音乐/歌曲生成 | 5.76 GiB | audio.cpp 已支持 `ace_step`，当前 ACE Music 可继续用 |
| CUDA 运行时包 | NVIDIA 目标机 GPU 推理 | 0.73 GiB | 仅目标机是 NVIDIA 时下；本机 GT 1010 无意义 |
| `Qwen3.5-9B-Q4_K_M.gguf` + `mmproj-F16.gguf` | 16GB 档主模型与视觉 | 6.15 GiB | 比当前 4B Q8 工具调用更稳；本机已有 MiMo 9B，可先不急着下 |

CUDA 包由 `core/engine-packs.js` 管理，包含主包 390,103,238 B 和 cudart 391,443,627 B；安装时校验 SHA256，不手工解压。

## 三、按目标机只选一档（P2）

不要把所有档位都下到同一台机器。目标机预算确定后，只下这一档的主模型和对应视觉投影。

| 目标机 | 主模型 | 代码模型 | 视觉 | 预计下载 |
| --- | --- | --- | --- | ---: |
| 16GB 内存 / 无独显 | Qwen3.5-9B Q4 + mmproj | 复用主模型 | 9B mmproj | 约 6.2 GiB |
| 24–32GB 显存 | Qwen3.6-27B Q4 + mmproj | 27B 复用 | 27B mmproj | 约 17.8 GB |
| 64–96GB 显存 | Qwen3.6-27B Q4/Q6 | Qwen3-Coder-Next 80B Q4 | 27B mmproj | 约 63–80 GB |
| 128GB 以上 | Qwen3.5-397B-A17B Q2 | Coder-480B Q2 | 397B mmproj | 约 260 GB 起 |
| 512GB 级 | Kimi-K2.5 Q3 | Coder-480B Q4 | 397B/大模型 mmproj | 约 700 GB 起 |

397B、Kimi、Coder-480B 的体积以模型目录实时探测为准，不在本机预下载。当前 D 盘剩余约 88 GB、C 盘约 29.6 GB，128GB 以上档位必须换盘或外接存储。

## 四、先不要下载（P3）

这些不是“不需要”，而是**代码还没接好，下了也用不上**：

| 项目 | 大小 | 为什么先不下 |
| --- | ---: | --- |
| CosyVoice3 Q8 | 2.10 GiB | 当前 TTS 只传文本/音色，没有参考音频和参考文本参数，零样本克隆链路未接 |
| Qwen3-ForcedAligner 0.6B | 1.06 GiB | 当前 ASR 没有传 `return_timestamps` 和 aligner 路径，词级时间戳未接 |
| VAD 模型 | 0.4–2.3 MB | 只有 `audio_chunk_mode=vad`，没有传 `--vad-model-path`，运行时也缺 VAD 资源 |
| Qwen-Image / FLUX / SDXL | 10–30 GB | 本地扩散只实现了 `sd15` 和 `z-image` 两族，其他家族没有后端 |
| Wan2.2 / LTX-2.5 / HunyuanVideo | 8–80 GB | 当前视频是“文生图 + TTS + ffmpeg 分镜”，没有视频扩散后端 |
| MusicGen / Stable Audio | 1–4 GB | 只有外部 HTTP 服务入口，没有本地 audio.cpp 家族 |

这些要等对应代码完成后再加进下载清单，避免白占几十 GB。

## 五、下载顺序与验收

1. 先续传 ASR，核对 2,473,017,600 字节和 SHA256；改回 `.gguf`，不要留 `.part`。
2. 再续传 TTS，核对 2,817,055,200 字节和 SHA256。
3. 启动打包版，设置本地 ASR 模型和本地 TTS 模型，保存后重开。
4. 用中文短句生成 WAV，确认真实时长、采样率、可播放。
5. 用这段 WAV 做 ASR，确认转写文本与原文一致；记录引擎、耗时、模型路径。
6. 通过后再下 P1；P2 等目标机确定后再下，不在本机堆全部档位。

## 六、校验值

```text
qwen3-asr-1.7b-q8_0.gguf
2,473,017,600 B
3bc2462eca3a3a8f56abcd860d0943ffdc0546547dde55a9d08589607d6f3936

qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf
2,817,055,200 B
c8ac3f94b6e73f137c0e7ecc9270bc8faec7a476ff799b87e48844d1d0987ac3

qwen3-asr-0.6b-q8_0.gguf
1,151,279,968 B
5c53bbb9a6b2ade85c16c290c560658ca18b78a23c323378528f1f945683fcbe

ace-step-1.5-turbo-q8_0.gguf
6,185,468,096 B
1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63
```

## 七、还需要补的代码

下载不是终点，下面三项决定“下完能不能用”：

1. **已完成（0.3.19）**：ASR 1.7B/0.6B、TTS 1.7B、ACE-Step 1.5 已进 `core/model-catalog.js`，模型库可下载、续传、按真实大小与 SHA256 校验；9B mmproj 文件名也已与真实文件对齐。
2. **未完成**：TTS 增加参考音频/参考文本参数，才能接 CosyVoice3 的零样本克隆和 Qwen3-TTS 的克隆模式。
3. **未完成**：ASR 增加词级时间戳与 VAD 资源路径，才能用 ForcedAligner 和长音频自动分块。

这三项完成前，P3 里的模型只保留链接，不下载。
