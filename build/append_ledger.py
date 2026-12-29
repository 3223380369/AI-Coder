# -*- coding: utf-8 -*-
import io
p = r'C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\AI码匠-计划台账与核销.md'
with io.open(p, 'r', encoding='utf-8') as f:
    s = f.read()

add = u'''

---

## APK 端 · 0.5.11 / 422（2026-12-24）

### 联网核实到的新事实（决定本轮改法）

| 事实 | 来源 |
|---|---|
| LFM3-Omni-2B：2.17B、32K 上下文、文本/图像/音频/视频输入，官方 GGUF 仓 `LiquidAI/LFM3-Omni-2B-GGUF`，Q4_K_M 1,099,630,080 字节 + mmproj Q8_0 506,842,528 字节，合计约 1.5G | Liquid 官方模型页与 llama.cpp 部署文档 |
| Gemma 4 E2B/E4B 官方投影器同时含视觉塔与音频塔；官方 Q8 投影器仅 532M/534M | llama.cpp 多模态清单（ggml-org 集合） |
| whisper large-v3-turbo-q5_0 = 574,041,195 字节，准确度优于同体积 medium | whisper.cpp 官方模型库与 2026 评测 |
| whisper large-v3-turbo 全精度 = 1,624,555,275 字节 | 同上 |
| Qwen3-Embedding-0.6B Q8_0 = 639,150,592 字节，2026 中文检索评测优于 bge-m3 | fastretrieval / freakyjolly 评测 |
| Qwen3-ASR-1.7B WER 5.40% 优于 whisper large-v3 7.16%，但需 vLLM，非 ggml，本项目引擎吃不了 | Open ASR Leaderboard 2026-10 |

以上链接全部在 2026-12-24 逐条 `curl -I` 实测，均 HTTP 200 并取到 Content-Length。

### 本轮任务与核销

| 编号 | 任务 | 改动 | 核销证据 | 状态 |
|---|---|---|---|---|
| A1 | 内置下载目录按最新模型重排 | `ModelCatalog.java` 重写为 30 条 + 自定义入口 | 编译 exit=0；dex 搜到 `LFM3-Omni-2B-Q4_K_M`、`gemma-4-E2B-it-Q4_0`、`ggml-large-v3-turbo-q5_0`、`Qwen3-Embedding-0.6B-Q8_0` | 已完成 |
| A2 | 向量模型可由用户指定（原为隐性缺口） | `Prefs.java` 加 `embed_model_path` + `embedModel()`；`Embed.java` 加 `preferred()` 优先用它，文件缺失回落自动挑 | 编译通过；dex 搜到 `embed_model_path` | 已完成 |
| A3 | 模型管理页支持绑定向量模型 | `SettingsModelMgrPage.java` 加「设为向量」按钮、角色标签、删除时解绑 | dex 搜到 `设为向量` | 已完成 |
| A4 | 升版打包 | 版本 421/0.5.10 → 422/0.5.11 | `aapt dump badging` 读出 versionCode=422、versionName=0.5.11；产物 73,442,705 字节 | 已完成 |

### 已发现的真实约束（写进文档，不在代码里掩盖）

1. mtmd 一次只能挂一个投影器：视觉与音频互斥，挂音频就不能看图。源码 `Agent.mmprojForTurn()` 注释与实现一致。
2. LFM3-Omni 的 24kHz 语音输出走 llama-tts / `/tts` 端点，Java 层未接，模型"自己说话"当前不可用；项目 TTS 仍是系统引擎。
3. mtmd 原生视频输入因缺 ffmpeg 被关，视频理解走"抽帧当图片"路线。
4. 向量模型原来只能按文件名关键词 + 体积最小自动挑，等于新下的高质量向量模型永远用不上——本轮已通过 A2/A3 修掉。

### 验证边界（如实）

编译、打包、包内字符串核对三层证据齐全。**真机 0 条**：本机 `adb devices` 为空，没有任何设备可连，所以下载速度、实际 tok/s、音频输入效果均无实测数据，台账不写"已验证"。
'''
s = s.rstrip() + add
with io.open(p, 'w', encoding='utf-8', newline='') as f:
    f.write(s)
print('台账已追加')
