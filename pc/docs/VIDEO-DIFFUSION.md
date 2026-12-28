# 本地视频扩散（Wan / LTX）

0.3.44 起，`video_generate` 不再只有“图片 + TTS + ffmpeg 分镜合成”，而是优先走本机 `stable-diffusion.cpp` 的 `vid_gen` 直出 mp4。

## 能力边界

- 运行时复用 `runtime/sd/sd-cli.exe`，不新增独立二进制。
- 支持两个模型家族：
  - `wan`：Wan 2.1 / 2.2 T2V、TI2V。必须传 `--vae-format wan`。
  - `ltx`：LTX-Video。若配置了音频 VAE，会额外传 `--audio-vae`。
- 支持 `auto`、`local`、`storyboard` 三种引擎模式：
  - `auto`：配置完整时走本地扩散，本地失败自动回退分镜。
  - `local`：只走本地扩散，失败直接报错，不静默回退。
  - `storyboard`：保持旧链路，图片 + TTS + ffmpeg 合成。
- 帧数按 `4n+1` 自动对齐（Wan 的时序 VAE 要求）；用户填 30 会得到 29，填 32 会得到 33。
- 超时按“像素 × 帧数 × 步数 ÷ 线程数”动态估算，最短 1800 秒，不设固定上限；设置里可显式覆盖。
- 生成结束校验输出文件存在且大于 1024 字节，避免把空文件当成功。
- 支持停止按钮：中断会杀掉 `sd-cli` 子进程，不只中断对话请求。

## 模型包

模型库内置 `wan21-t2v-13b-q8`（角色 `video`，运行时 `sd.cpp`，家族 `wan`）：

| 文件 | 用途 | 字节数 | SHA256 |
| --- | --- | --- | --- |
| `wan2.1_t2v_1.3b-q8_0.gguf` | 扩散模型 | 1,587,083,488 | `8f10260cc26498fee303851ee1c2047918934125731b9b78d4babfce4ec27458` |
| `wan_2.1_vae_fp32-f16.gguf` | VAE | 253,875,904 | `290e463b9d6680146cfd06e5740adb918b239ac8aef1f64f9d4d35fa11747bcd` |
| `umt5-xxl-encoder-Q4_K_M.gguf` | 文本编码器 | 3,655,145,312 | `17cf97a5bbbc60a646d6105b832b6f657ce904a8a1ad970e4b59df0c67584a40` |

下载源为 ModelScope 的 `calcuis/wan-gguf` 与 `city96/umt5-xxl-encoder-gguf`。目录页的“填入设置”会按文件 `kind`（diffusion / vae / textEncoder）自动填到对应字段，并把视频引擎切到 `local`。

## 设置项

`设置 → 模型` 的“本地视频生成”：

- 引擎：`auto` / `local` / `storyboard`
- 运行时、家族、扩散模型、VAE、文本编码器、音频 VAE
- 后端：`auto` / `cpu` / `vulkan` / `cuda` / `hip` / `metal`
- 线程、宽、高、帧数、FPS、步数、CFG、超时、反向提示词
- `--offload-to-cpu`、`--vae-tiling`、`--temporal-tiling`

卸载模式会显式分配 `te=cpu,vae=cpu,diffusion=<device>`，避免小显存机器把 3.6GB 文本编码器塞进显卡；大显存机器可以关闭卸载，让文本编码器也上 GPU。

## 工具参数

`video_generate` 新增：

- `engine`：`auto` / `local` / `storyboard`
- `frames`：帧数，自动对齐 4n+1
- `steps`：采样步数
- `cfg`：CFG
- `negative`：反向提示词
- 原有 `prompt`、`width`、`height`、`fps`、`duration`、`images`、`scenes` 保持兼容

有 `images` 或 `scenes` 时仍走分镜链路；只有纯文本且本地配置完整时才走扩散直出。

## 最小验收命令

```powershell
sd-cli.exe -M vid_gen `
  --diffusion-model D:\codeagent\dl\wan21-t2v-1.3b\wan2.1_t2v_1.3b-q8_0.gguf `
  --vae D:\codeagent\dl\wan21-t2v-1.3b\wan_2.1_vae_fp32-f16.gguf `
  --t5xxl D:\codeagent\dl\wan21-t2v-1.3b\umt5-xxl-encoder-Q4_K_M.gguf `
  -p "一只橘猫在窗台看雨" -W 256 -H 256 --video-frames 9 --fps 8 `
  --steps 4 -o D:\codeagent\tmp\wan-256.mp4 --vae-format wan `
  --backend cpu --offload-to-cpu --vae-tiling
```

256×256、9 帧只是冒烟参数；480P/33 帧按机器能力自行加。代码里没有把 256 或 9 帧写成上限。

## 已验证

- 单元测试：`diffusion.test.js` 覆盖视频状态、缺文本编码器、家族识别、4n+1 对齐、关键参数、卸载时后端分配。
- 工具测试：`video-local.test.js` 覆盖本地成功产出 mp4、local 失败不静默回退。
- 目录测试：`model-catalog-video.test.js` 覆盖三件套、角色、运行时、大小、SHA。
- 角色矩阵：14 个角色，`video` 未配置时提示“自动回退分镜”。
- 全量 `npm test` 通过。

真实 Wan 出片验收记录见 `VERIFICATION-VIDEO-0344.md`。
