# 0.3.44 本地视频扩散真实验收

日期：2026-12-19（Asia/Shanghai）

## 结论

本地视频扩散链路已真实跑通：模型三件套下载并逐字节校验，`sd-cli -M vid_gen` 真实出片，项目内 `video_generate` 工具走本地分支真实出片，输出可被 ffmpeg 识别为 H.264 mp4。

## 模型三件套

目录：`D:\codeagent\dl\wan21-t2v-1.3b`

| 文件 | 字节数 | SHA256 | 校验 |
| --- | --- | --- | --- |
| `wan2.1_t2v_1.3b-q8_0.gguf` | 1,587,083,488 | `8f10260cc26498fee303851ee1c2047918934125731b9b78d4babfce4ec27458` | 通过 |
| `wan_2.1_vae_fp32-f16.gguf` | 253,875,904 | `290e463b9d6680146cfd06e5740adb918b239ac8aef1f64f9d4d35fa11747bcd` | 通过 |
| `umt5-xxl-encoder-Q4_K_M.gguf` | 3,655,145,312 | `17cf97a5bbbc60a646d6105b832b6f657ce904a8a1ad970e4b59df0c67584a40` | 通过 |

下载源：ModelScope `calcuis/wan-gguf` 与 `city96/umt5-xxl-encoder-gguf`。中途出现 DNS 解析失败，补传后大小与哈希一致。

## 直接调用 sd-cli

参数：`256×256`、9 帧、8 fps、4 步、CPU、`--vae-tiling`、seed 42。

结果：

- 采样 4 步，每步约 18.9 秒，采样 75.20 秒。
- VAE 解码 42.28 秒，整条 DGL 139.52 秒。
- 输出 `D:\codeagent\tmp\wan-256.mp4`，66,606 字节。
- ffmpeg 识别：H.264 High、yuv420p、256×256、8 fps、时长 1.13 秒。

第一次出片失败，`sd-cli` 报：

```
[E] media I/O failed: ... video output format 'mp4' requires FFmpeg
```

原因是 `sd-cli` 保存 mp4 时从 PATH 找 ffmpeg，而运行时只把 `runtime/sd` 加进 PATH。已在 `core/diffusion.js` 的 `generateVideo` 中把 `resources.ffmpegPath()` 所在目录加入子进程 PATH，重跑成功。

## 项目工具真实调用

调用 `tools/video_generate.js` 的 `run`，设置 `videoEngine=local`、Wan 三件套、CPU、9 帧、8 fps、4 步，输出到独立工作区 `D:\codeagent\tmp\vws`。

结果：

```json
{
  "ok": true,
  "output": "本地视频扩散已生成：D:\\codeagent\\tmp\\vws\\wan-tool.mp4\n引擎：stable-diffusion.cpp · wan\n256×256，9 帧，8 fps\n大小：0.06 MB，256×256，1.13 秒",
  "files": ["wan-tool.mp4"],
  "meta": {
    "engine": "stable-diffusion.cpp",
    "family": "wan",
    "width": 256,
    "height": 256,
    "frames": 9,
    "fps": 8,
    "steps": 4,
    "seed": 42,
    "model": "wan2.1_t2v_1.3b-q8_0.gguf",
    "timeoutSec": 1800
  },
  "seconds": 140
}
```

产物 `wan-tool.mp4`：66,606 字节，SHA256 `0494d2e433e9fb4dfe8e5ebb5e479e211d20e89a15b5760867a679a9e1a2475f`，256×256、8 fps、1.13 秒、H.264。

## 20 步质量复跑

同一组参数把步数从 4 提到 20，提示词加“电影感光影”，12 线程 CPU：

- 采样 20 步，每步约 17.35 秒，采样 348.41 秒；VAE 解码约 42 秒。
- 输出 `D:\codeagent\tmp\wan-256-20.mp4`，43,071 字节，256×256、8 fps、1.13 秒、H.264。
- 抽第 5 帧检查：橘猫背对镜头坐在窗前看雨，雨痕、窗框和猫的轮廓可辨认，不再是 4 步时的模糊色块。

这说明 4 步只是冒烟参数，实际可用画质需要 20 步左右；工具默认步数取设置，未写死 4。

## 内存条件

本机 16GB。第一次 `t5 graph allocation failed` 时系统只剩 3.3GB 可用内存；停止三个项目 `llama-server` 后可用 7.4GB，T5 3.48GB + 扩散 1.51GB + VAE 0.24GB 正常装入，生成成功。这不是代码写死上限，而是本机同时驻留主模型导致的内存竞争；目标机按实际内存调度。

## 状态检测

配置三件套后 `diffusion.videoStatus` 返回：

```json
{
  "available": true,
  "family": "wan",
  "runtimeDir": "D:\\codeagent\\pc\\runtime\\sd",
  "reason": ""
}
```

角色矩阵中 `video` 角色会显示 Wan/LTX 与模型名；未配置时提示“自动回退分镜”。

## 测试

- `node test/diffusion.test.js`：通过，含 4n+1、Wan VAE 参数、CPU 卸载后端分配。
- `node test/video-local.test.js`：通过，含 local 成功、帧数、local 失败不静默回退。
- `node test/model-catalog-video.test.js`：通过，含三件套、角色、运行时、字节数、SHA。
- `npm test`：全量通过。

## 打包版前端核验

0.3.44 安装包：`dist\AI码匠-0.3.44-win-x64.exe`，389,915,169 字节，SHA256 `D498736EB0B4CAE589015C493CDEB79F9BDF66681CBA874E2792A6379D603C55`。

启动 `dist\win-unpacked\AI码匠.exe --remote-debugging-port=9244`，通过 CDP 在真实渲染页核验：

- `setVideoEngine`、`setVideoLocalRuntime`、`setVideoLocalModel`、`setVideoLocalVae`、`setVideoLocalTextEncoder`、`setVideoLocalBackend`、`setVideoLocalFrames`、`setVideoLocalFps`、`setVideoLocalSteps`、`setVideoLocalWidth`、`setVideoLocalHeight`、`setVideoLocalOffload`、`setVideoLocalVaeTiling`、`videoLocalHint` 全部存在。
- 调用 `settings:save` 写入 Wan 三件套和 `videoEngine=local`，返回的完整设置里字段已落盘。
- 调用 `diffusion:videoStatus` 返回 `available: true`、`family: "wan"`、`runtimeDir: "D:\\codeagent\\pc\\runtime\\sd"`、`reason: ""`。

## 未覆盖

- 本机只有 GT 1010 2GB，未验证 CUDA/ROCm/Metal 视频后端；代码按设备动态分配，未写死。
- 480P/33 帧及以上只做了参数通路，未在本机跑完（CPU 时间会显著增加）。
- LTX 家族只做了参数与状态识别，未下载 LTX 模型实测。
