# proj · Android 工程

这是 AI 码匠的 Android 源码目录，项目说明、构建步骤、搜索能力和已知限制统一写在仓库根目录的 [`README.md`](../README.md)。

## 结构

- `java/com/codeagent/local/`：Android 端全部 Java 类。入口 `MainActivity`，智能体循环 `Agent`，检索 `Research`，工作区 `Workspace` / `EditorView`，设置 `SettingsView`，本地 API `HttpServer`，出图 `ImageGen`（在线通道）/ `ImageLocal`（本地扩散引擎）。
- `jni/`：`llama_jni.cpp` + `CMakeLists.txt`，链接 llama.cpp 与 `mtmd`。
- `jni_audio/`：`whisper_jni.cpp` + `CMakeLists.txt`，链接 whisper.cpp。
- `res/`：布局、颜色、图标、导航样式。
- `assets/alpine.tar.gz`：沙箱 rootfs；`assets/easylistchina.txt`：广告规则。
- `AndroidManifest.xml`：版本 `0.3.91` / versionCode `391`，`minSdk 24`、`targetSdk 35`，`extractNativeLibs="true"`（原生库要解压成实体文件才能执行）。

## 出图怎么跑

两条路，设置页「生成与媒体」里选：自动（本地优先）／只走本地／只走在线。

- 本地：`stable-diffusion.cpp` 命令行引擎交叉编译成 arm64，命名 `libsdcli.so` 放进 `lib/arm64-v8a/`，运行时从原生库目录直接执行（安卓只允许从这里执行代码）。模型自己放：`files/models/`、外部存储的 `models/`，或在设置里填绝对路径。步数、线程、尺寸、单张超时全部按用户填的跑，代码里不设上限；尺寸只按模型要求对齐到 64 的倍数。
- 在线：免密在线出图服务，也可以换成自己的接口模板（支持 `{prompt} {width} {height} {seed}` 占位符）与令牌。

本地引擎需要 Android 10（API 29）及以上，低版本会如实提示并走在线。

## 两套底座（精简版 / 完整发行版）

- 精简版：`assets/alpine.tar.gz`（Alpine 3.20.3），随包装，开机就能用，体积小。
- 完整发行版：Ubuntu base 24.04（arm64），**不随包**，在设置页「运行环境 → 完整发行底座」里点下载，落到 `files/linux/rootfs-ubuntu`。首次约 29 MB，支持断点续传（服务器给 206 就接着写）；下完自动解压、写好 DNS 与 `ports.ubuntu.com` 软件源，跑通 `apt` 才算装成，装不成会把半成品清掉并说明原因。
- 两套互不影响：装、删、切换都只动自己的目录。切到完整底座后 `apt-get` 可用，很多按常规发行版编译的程序能直接跑；随时可以切回精简版，也可以在设置里删掉完整底座回收空间。
- 实现：`BaseRoot.java`（下载 / 校验 / 解压 / 删除 / 体积统计），`Sandbox.java` 的 `pickRoot()` 按 `sb_root` 选底座，目录不完整时自动回落精简版。

## 构建

在仓库根目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File tools\fetch_src.ps1
powershell -ExecutionPolicy Bypass -File build.ps1
```

产物在 `build\out\AI-Coder-debug.apk`。

`build.ps1` 不会下载 `libsdcli.so`。要自己生成本地出图引擎：

1. 拉 `stable-diffusion.cpp` 源码，并把它的 `ggml` 子模块按 `.gitmodules` 指向的版本放进 `ggml/`。
2. 用 NDK 交叉编译（`ANDROID_PLATFORM=android-29`，`SD_OPENSSL=OFF`、`SD_WEBP=OFF`、`SD_WEBM=OFF`、`SD_BUILD_PCH=OFF`、`GGML_OPENMP=OFF`、`GGML_NATIVE=OFF`），目标 `sd-cli`。
3. `llvm-strip --strip-unneeded` 后改名 `libsdcli.so`，放到仓库根目录的 `assets\libs\`，打包脚本会自动写进 `lib/arm64-v8a/`（不压缩存放，保证 16KB 页对齐）。
