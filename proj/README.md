# proj · Android 工程

这是 AI 码匠的 Android 源码目录，项目说明、构建步骤、搜索能力和已知限制统一写在仓库根目录的 [`README.md`](../README.md)。

## 结构

- `java/com/codeagent/local/`：42 个 Java 类。入口 `MainActivity`，智能体循环 `Agent`，检索 `Research`，工作区 `Workspace` / `EditorView`，设置 `SettingsView`，本地 API `HttpServer`。
- `jni/`：`llama_jni.cpp` + `CMakeLists.txt`，链接 llama.cpp 与 `mtmd`。
- `jni_audio/`：`whisper_jni.cpp` + `CMakeLists.txt`，链接 whisper.cpp。
- `res/`：布局、颜色、图标、导航样式。
- `assets/alpine.tar.gz`：沙箱 rootfs；`assets/easylistchina.txt`：广告规则。
- `AndroidManifest.xml`：版本 `0.1.2` / versionCode `151`，`minSdk 24`、`targetSdk 35`。

## 构建

在仓库根目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File tools\fetch_src.ps1
powershell -ExecutionPolicy Bypass -File build.ps1
```

产物在 `build\out\AI-Coder-debug.apk`。
