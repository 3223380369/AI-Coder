# 源码入库清单（AI-Coder）

仓库：`3223380369/AI-Coder` 分支 `main`
最后一次核验：2026-12-29，`main` = `a91e4cdc6f7d7880f80d848d061bbdb75fd29697`
核验口径：`GET /repos/3223380369/AI-Coder/git/trees/<sha>?recursive=1` → 33049 条条目、28957 个 blob，`truncated=false`

## 一、入库范围（我们自己的代码 + 全部引擎/参考源码）

| 路径 | 文件数 | 说明 |
| --- | --- | --- |
| `proj/` | 136 | 安卓工程：Java、JNI 胶水、清单、构建脚本、assets 配置 |
| `pc/` | 582 | 电脑版 Electron：main.js / preload / main / core / renderer / scripts / test / skills / proj / docs / regression / tools（59 个工具脚本）/ assets |
| `tools/` | 446 | 构建、打包、推送、诊断脚本 |
| `docs/` | 60 | 架构、审计、研究、验收记录 |
| `src/` | 17545 | 引擎源码全量：`llamacpp`（10251）、`sd`（2920）、`whisper.cpp-master`（2298）、`kleidiai-v1.32.0`（1977）、`opencl-headers`（71）、`build-android`（23）、`opencl-stub`（3） |
| `ref4/` | 8656 | 参考源码副本：MobiInfer、PocketPal 原版与两个中文分支 |
| `ref6/` | 768 | google-ai-edge/gallery |
| `ref5/` | 231 | ego-lite |
| `ref/` `ref2/` `ref3/` | 22 | 早期参考片段（orca/pocketorca 笔记、ldr/vane、easylist/readability） |
| `pocketorca/` | 5 | 参考工程骨架 |
| `backup-before-fix-20261224/` | 103 | 修复前的 Java 快照（保留以便比对） |
| `smoke/` | 24 | 冒烟测试产物样本 |
| 根目录 | 若干 | `main.js`、`preload.js`、`package.json`、`build.ps1`、`README.md`、`NOTICE.md`、`.gitignore` 等 |

合计 **28957 个文件**在库。

## 二、没入库的东西（都不是本项目的源码）

| 类别 | 当时体积 | 为什么不入库 |
| --- | --- | --- |
| `sdk/`（Android SDK / NDK） | 8.2 GB | 第三方工具链，按官方 SDK Manager 装；里面是编译器、头文件、平台镜像 |
| `dl/`（模型与引擎下载物） | 53.9 GB | 模型权重与下载缓存：gguf、zip、deb、rootfs 等 |
| `models/` | 5.6 GB | 本地模型权重 |
| `build/` | 7.2 GB | 编译中间产物与 dex 转储 |
| `pc/dist/`、`pc/runtime*`、`pc/node_modules/` | 约 8 GB | Electron 打包产物、运行时内置工具链、依赖目录 |
| `wsl/` | 3.5 GB | WSL 根文件系统镜像 |
| `tools/jdk/`、`tools/git/` | 数百 MB | 内置 JDK / MinGit 二进制（`lib/modules`、`git.exe` 等），非源码 |
| 各类二进制 | — | `.so .a .dll .exe .bin .gguf .apk .zip .jar .class .dex .o .lib .pdb .png .jpg .mp3 .wav .mp4 .safetensors .onnx .pt .jmod .jsa` 等 |
| `src/build-android/bin/sd-cli` | 310 MB | 已编译的可执行文件，不是源码（源码在 `src/sd/`） |
| `ref4/.../Android-App/assets/中文问题集_md` 等 | 0 MB | 解压出来的乱码文件名残留（同名文件已以正常名字入库） |
| `*.bak`、`*.log`、`runs.jsonl` | 很小 | 编辑器备份、构建日志、运行记录，不属于源码 |

需要连上述任何一类一起入库，单独说明即可补。

## 三、怎么核验

```bash
# 只读，不需要 token 也能看公开仓库
curl -s https://api.github.com/repos/3223380369/AI-Coder/git/trees/main?recursive=1 | python -c "import json,sys;d=json.load(sys.stdin);print(len([x for x in d['tree'] if x['type']=='blob']))"
```

克隆核对：

```bash
git clone --depth 1 https://github.com/3223380369/AI-Coder.git
cd AI-Coder && git ls-files | wc -l     # 28957
```
