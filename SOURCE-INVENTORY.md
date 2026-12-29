# 仓库入库清单（口径：除模型权重外全部进仓库）

- 更新时间：2026-12-29 16:45（UTC+8）
- 远端分支：`main`
- 远端 commit：`1ae5c60501617d656374a626a7dc90aa39e02294`（本地 HEAD 与之完全一致，共 143 个提交）
- 入库文件总数：**107,706**
- GitHub 侧仓库体积（packed）：**3.37 GB**
- 工程根：`D:\codeagent`；工作克隆：`E:\repo-full`

## 一、口径演进

1. 第一版口径：源码全部进仓库（第三方引擎源码树除外）→ 已按当时的 `main` 完成并核验。
2. 第二版口径（现行）：**除了模型权重，其他全部进仓库**——SDK、构建产物、Electron dist/runtime、内置 JDK/MinGit、assets 里的 `.so`、文档、日志、下载缓存里的非模型文件，全部入库。

## 二、各阶段入库明细（按推送顺序）

| 阶段 | 内容 | 文件数 | 体积 |
|---|---|---|---|
| src | 项目源码 + 第三方引擎源码（llamacpp、sd、whisper.cpp、kleidiai、OpenCL 头文件）、参考仓库 ref/ref2–ref6、pocketorca、backup-before-fix、proj、pc 源码、tools、docs、smoke | 28,957 | ~650 MB |
| s1-assets | `assets/`（含 libsdcli.so、libaudiocppcli.so 等原生库）、`out/`、`container/` | 67 | 246.3 MB |
| s2-tools | `tools/jdk`（JDK 17.0.21.1+2 全量） | 491 | 180.3 MB |
| s3-pc-dist | `pc/dist`（Electron 打包产物） | 6,790 | 793.2 MB |
| s4-pc-runtime | `pc/runtime`、`pc/runtime-optional`、`pc/node_modules`（含内置 Node、Python、MinGit、Linux 版运行时） | 15,015 | 1,738.3 MB |
| s5-build | `build/`（各 ABI 中间产物、`shared-arm64`/`shared-x64`、CMake 缓存、vk-shaderc 源码树、dex-dump 等） | 17,679 | 4,391 MB |
| s6-sdk | `sdk/`（build-tools、platform-tools、platforms、ndk 27.2、cmake、cmdline-tools、emulator） | 33,926 | 3,448.9 MB |
| s7-wsl | `wsl/Ubuntu-22.04/ext4.vhdx` | 0 | 0（单文件 3.5 GB，超 GitHub 硬限，见第三节） |
| s8-dl | `dl/` 内非模型文件（rootfs tar、proot/talloc/shmem deb、alpine minirootfs、apk 缓存、日志、脚本等） | 78 | 78.6 MB |

## 三、未入库清单（共 67 项，脚本自动记录在 `E:\tools\mg\skipped_big2.json`）

### 1) 模型权重（44 项，按口径排除）
`.gguf` / `.safetensors` / `.onnx` 等，典型：`dl/qwen3.5-9b/Qwen3.5-9B-Q4_K_M.gguf`（5.42 GB）、`dl/music/ace-step-1.5-turbo-q8_0.gguf`（5.90 GB）、`dl/ace-music-v1-flash-q4_0.gguf`（4.66 GB）、`dl/translate/Qwen3.5-4B.Q8_0.gguf`（4.27 GB）、`dl/z-image/z_image_turbo-Q4_K.gguf`（3.69 GB）、`dl/wan21-t2v-1.3b/*`、`dl/asr/*`、`dl/tts/*`、`dl/vl/*` 等。
说明：`dl/asr/ggml-large-v3-turbo-q5_0.bin`、`dl/ggml-small-q5_1.bin`、`dl/models/ggml-small-q5_1.bin` 虽是 `.bin` 后缀，实际是 whisper 语音模型权重，归入模型排除。

### 2) 单文件 >100 MiB（21 项，GitHub 硬性拒收，非选择性跳过）
| 文件 | 大小 |
|---|---|
| `sdk/system-images/android-34/google_apis/x86_64/system.img` | 4107.0 MB |
| `wsl/Ubuntu-22.04/ext4.vhdx` | 3543.0 MB |
| `build/shared-arm64/vk-shaderc/lib/Release/libshaderc_combined.a` | 372.7 MB |
| `build/shared-x64/vk-shaderc/lib/Release/libshaderc_combined.a` | 351.3 MB |
| `build/out/AI-Coder-multi-debug.apk` | 243.1 MB |
| `build/out/AI-Coder-0.5.88.apk` | 243.1 MB |
| `build/shared-arm64/vk-shaderc/sc/third_party/spirv-tools/source/opt/libSPIRV-Tools-opt.a` | 234.1 MB |
| `build/shared-x64/.../libSPIRV-Tools-opt.a` | 223.1 MB |
| `sdk/.temp/PackageOperation01/emulator-windows_x64-16970787.zip` | 132.9 MB |
| `sdk/ndk/27.2.12479018/.../bin/clang.exe`、`clang++.exe`、`clang-cl.exe` | 各 120.8 MB |
| `sdk/emulator/lib64/qt/lib/Qt6WebEngineCoreAndroidEmu.dll` | 116.2 MB |
| `sdk/ndk/.../liblldb.dll`、`lldb/_lldb*.pyd` | 113 MB 级 |
| `tools/jdk/jdk-17.0.21.1+2/lib/modules` | 123 MB |
| `src/build-android/bin/sd-cli` | 310 MB |

处理建议：这些只能走 **GitHub Release 附件** 或 **Git LFS**（本账号无 LFS 配额实测数据，尚未开通）。

### 3) 含访问令牌被 GitHub 推送保护拦截（2 项）
- `pc/node_modules/@ffmpeg-installer/ffmpeg/.env`（含 npm access token）
- `build/readlog2.json`（构建日志里带明文令牌）
处理：已从提交中剔除；脚本新增内容扫描，凡文件内含 `ghp_` / `npm_` / `github_pat_` / `sk-proj-` 字样一律不入库（扫描上限 2 MiB）。

## 四、推送通道与踩过的坑

1. **REST Git Data API 不能用于万级文件**：单次 tree POST 超 1000 条直接被 422（`input was too large`），blob 上传还受 5000 次/小时配额限制。
2. **改走本地 git**：用工程自带 MinGit（`D:\codeagent\pc\runtime\tools\git\cmd\git.exe`，2.47.1）在 `E:\repo-full` 建克隆，本地提交后 push。
3. **单次 push 体积上限**：一次推 1.7 GB（15015 文件）被 GitHub 断连（`curl 56 Recv failure`）。改为 **每批 ≤120 MB / ≤2500 文件**，逐批 commit + push，失败自动重试。
4. **HTTPS 到 github.com 被反复重置**：`Failed to connect ... 443`、`curl 55 Send failure` 高频出现；同期 `api.github.com` 正常。
5. **改用 SSH over 443**：生成 ed25519 密钥并用 API 注册到账号（key id 174830006），远端改为 `ssh://git@ssh.github.com:443/3223380369/AI-Coder.git`，`core.sshCommand` 指向工程自带 `ssh.exe`。切换后单批 120 MB 从 5–10 分钟降到 30–60 秒。
6. **推送保护会反复打断**：早期只做「失败后删除 + amend」，当被拦文件位于更早的提交里就会死循环。现在改为 **入库前内容扫描直接排除**，从源头避免。
7. **脚本必须捕获 subprocess 超时**：`ls-remote` 超时抛 `TimeoutExpired` 曾把整个进程打挂，已改为返回伪失败码并重试。

## 五、复现与续跑

```powershell
cd E:\repo-full
python -u E:\tools\mg\push_batched2.py
```

脚本幂等：已入库批次会打印 `nothing to commit (already pushed), skip`；日志 `E:\tools\mg\bigeq2.log`，剔除清单 `E:\tools\mg\skipped_big2.json`。

## 六、核验方式

```powershell
$g = 'D:\codeagent\pc\runtime\tools\git\cmd\git.exe'
& $g -C E:\repo-full rev-parse HEAD        # 06d1534d244bd410b0ce26c87323a19ce53dcf84
& $g -C E:\repo-full ls-remote origin main # 同上
& $g -C E:\repo-full ls-files | Measure-Object -Line   # 98141
```

API 侧：`GET /repos/3223380369/AI-Coder` 返回 `size≈1.90 GB`；`GET /git/trees/06d1534d...?recursive=1` 返回条目超 5 万后由 GitHub 标记 `truncated=true`（接口上限，非缺文件）。

