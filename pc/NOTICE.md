# 第三方组件与许可说明（NOTICE）

本目录是 AI 码匠（本地优先桌面版）的源码工程。程序里内置了几套开源运行时与服务，
它们各自带着自己的许可证，分发时必须一并保留。这里列清楚“用了什么、谁的、许可在哪”。

## 内置运行时

| 组件 | 用途 | 许可证 | 许可文本位置 |
| --- | --- | --- | --- |
| Electron | 桌面外壳与渲染进程 | MIT | `node_modules/electron/LICENSE`（随安装包附带 Chromium 许可页 `LICENSES.chromium.html`） |
| llama.cpp（含 GGML、cpp-httplib、Go 相关） | 本地大模型推理、嵌入、重排、读图 | MIT（cpp-httplib 为 MIT、Go 为 BSD-3-Clause） | `runtime/llama/LLAMA_CPP_LICENSE`、`runtime/llama/LLAMA_CPP_VENDORS_LICENSE`、`runtime/llama/CPP_HTTPLIB_LICENSE`、`runtime/llama/GO_LICENSE` |
| audio.cpp（含 Qwen3-ASR / Qwen3-TTS / ACE 系列） | 本地语音转写、语音合成、音乐生成 | 上游 Apache-2.0（audio.cpp 自带许可，含 GGUF 量化相关声明） | `runtime/audio/LICENSE` |
| stable-diffusion.cpp（含 GGML 与图像编解码库） | 本地图片与视频扩散 | MIT（随附 BoringSSL、libwebp、libsharpyuv 等各自许可） | `runtime/sd/ggml.txt`、`runtime/sd/boringssl.txt`、`runtime/sd/libwebm.txt`、`runtime/sd/libsharpyuv.txt` |
| FFmpeg | 音视频转码、抽帧、合成 | LGPL/GPL（按所分发构建的编译选项决定） | 随 `runtime/ffmpeg/ffmpeg.exe` 一同分发，许可证以该构建的上游声明为准 |
| Node.js（便携运行时） | 工具链与脚本执行 | MIT 及第三方组件许可 | `runtime/node/` 内附带的各包许可文件 |
| sherpa-onnx（可选语音模型运行时） | 离线语音识别 | Apache-2.0 | `runtime/asr/` 对应目录 |
| Monaco Editor（`assets/monaco`） | 代码编辑 | MIT | `assets/monaco/` 内保留的上游声明 |
| EasyList China（`assets/easylistchina.txt`） | 内置广告过滤规则 | CC BY-SA 3.0（EasyList 系项目惯例） | 见 EasyList 项目页 |

## 模型权重

模型权重不在本仓库内分发。程序只提供下载入口与校验（大小、SHA256），
权重各自的许可（Apache-2.0、MIT、社区许可等）由使用者按其原始发布页遵守。

## 本项目自有代码

自有代码的许可证**尚未确定**，因此在确定之前不随附开源许可证文本，
也不对外声明为任何既有的开源许可。确定后再补 `LICENSE` 与本文件的对应条款。

## 维护要求

新增任何内置二进制、脚本库或前端依赖时，必须同时补上：
1. 该组件的名称、用途、许可证；
2. 许可文本的实际路径（不能只写“见官网”）；
3. 若许可证要求保留版权声明，必须原样保留，不得删改。
