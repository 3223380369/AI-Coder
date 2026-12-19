# 本地音乐生成真实验收（2026-12-17）

## 结论

本机 16GB 内存、GT 1010 2GB 显卡上，`AI码匠 0.3.17` 已真实跑通「中文描述 → 本地 ACE Music V1 Flash → WAV → 应用内播放器」全链路，不再依赖任何在线音乐服务。

- 真实产物：`D:\codeagent\tmp\p0-035-clean\应用内音乐.wav`
- 大小：1,536,078 字节（1500.1 KB）
- 格式：PCM s16le，48 kHz，双声道，8.00 秒
- 响度：平均 -20.8 dB，峰值 -6.4 dB，不是静音占位
- 生成后播放器进度从 0:00 走到 8/8，应用内可播放

## 引擎与模型

- 运行时：audio.cpp `v0.9.8-mr3-acemusic` Windows x64 Vulkan portable
- 位置：`runtime\audio`，打包后随应用进入 `resources\app\runtime\audio`
- `audiocpp_cli.exe`：36,844,032 字节
- 运行时目录合计：约 149.7 MB
- 模型：`D:\codeagent\dl\ace-music-v1-flash-q4_0.gguf`
- 模型大小：4,889,678,528 字节（4663.16 MB）
- SHA256：`6c29a9a25f1f4f4d303f36437f0a7055d4ecffcedb7d6a8885d61370fb66b9b3`，与 ModelScope 返回值一致
- 本机后端：CPU + `mem_saver=true`，因为 2GB 显存装不下 Q4 模型标称约 6.8GB 峰值
- 目标机：设置里后端选 `auto` 时现在交给 audio.cpp 的 `best`，按真实显卡、显存和运行时自动选 Vulkan/CUDA/ROCm/Metal，不再固定 CPU

## 第一次前台失败与修复

0.3.16 第一次在前台生成时失败：

```
ggml_backend_cpu_buffer_type_alloc_buffer: failed to allocate buffer of size 7396917248
audiocpp_cli failed: cannot reserve graph activation workspace
```

原因不是模型损坏，而是主模型 Qwen3.5-4B Q8 仍占用内存，加上 audio.cpp 约 7.4GB 图工作区，超过本机 16GB 物理内存。

0.3.17 增加动态内存调度：

- 调 `music_generate` 前按真实音乐模型体积估算峰值：`模型体积 × 2.9 + 0.5GB`，下限 8GB，不是固定机器档位
- 当前空闲内存足够时不卸载主模型
- 不够时临时卸载主模型，界面显示「内存调度 · 完成」
- 音乐生成结束自动重载主模型，界面回到「Qwen3.5-4B.Q8_0 · 已加载」，同一轮对话继续输出总结

实测卸载主模型后 `audiocpp_cli` 工作集约 9.35GB，独立完成生成；生成结束后主模型自动恢复，端口仍为 18080。

## 前台步骤与结果

1. 设置 → 专用模型：音乐生成显示「文件就绪 / 已配置」
2. 新对话输入中文：「生成一段八秒的纯音乐，温暖钢琴加轻柔弦乐，保存为应用内音乐.wav」
3. 模型先输出 `music_generate` 调用，界面显示「music_generate · 执行中」
4. 同时出现「内存调度 · 完成」，主模型状态变为「模型未加载」
5. 约 5 分钟后界面出现音频播放器，时长 0:08
6. 模型继续调用 `audio_edit` 把 `out/music.wav` 转存为 `应用内音乐.wav`
7. 最终卡片显示文件名、路径、大小 1500.1 KB
8. 点击播放，进度条走到 8/8

## 工具选择修复

此前 0.3.15 里「生成音乐」没有专门工具路由，4B 模型看到的是 `list_dir`，会先去翻工作区而不是调用音乐引擎。

0.3.17 修复：

- 新增音乐意图路由：音乐、歌曲、作曲、编曲、配乐、旋律、歌词、纯音乐、music、ace_music、ace_step
- 音乐任务优先暴露 `music_generate`、`music_analyze`、`audio_edit`、`media_probe`
- 纯音乐生成时收掉 `list_dir`、`run_command`、`read_file`、`write_file`、`project_index`、`code_task` 等无关工具，避免小模型跑偏
- 系统提示明确：音乐生成只用 `music_generate`，禁止用 Python/ffmpeg 自己拼音频

工具选择单测结果：`music_generate,music_analyze,audio_edit,media_probe`。

## 回归测试

- `node test/media-intent.test.js`：通过，含音乐工具暴露与禁止 `list_dir` 的断言
- `node test/audio-engine.test.js`：通过
- `node --check main.js`、`node --check core/agent.js`：通过
- `npm test`：全量 42 个脚本通过
- `npm run pack`：0.3.17 打包成功，运行包含 `runtime/audio/audiocpp_cli.exe`、`tools/music_generate.js` 和新版 `core/agent.js`

## 发布包

- `D:\codeagent\pc\dist\AI码匠-0.3.17-win-x64.exe`
- 大小：389,863,461 字节（371.8 MB）
- SHA256：`DC8A694FB0476237EA5479F2499D09F640768C664EFA14B7C9360B2F44402729`


## 仍需注意

- 音乐模型 4.66GB 不随安装包内置，安装后需在设置里选择模型文件；运行时会随包提供
- 16GB 本机首次生成 8 秒音乐约 5 分钟，属于 CPU 实测速度；32GB 以上或带独显的机器可用 Vulkan/CUDA 后端，不需要这套卸载回退
- 时长、步数、线程、超时、歌词都可在设置里改；超时 0 表示按实际时长自动放宽，不封顶
