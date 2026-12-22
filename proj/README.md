# proj · Android 工程

这是 AI 码匠的 Android 源码目录，项目说明、构建步骤、搜索能力和已知限制统一写在仓库根目录的 [`README.md`](../README.md)。

## 结构

- `java/com/codeagent/local/`：Android 端全部 Java 类。入口 `MainActivity`，智能体循环 `Agent`，检索 `Research`，工作区 `Workspace` / `EditorView`，设置 `SettingsView`，本地 API `HttpServer`，出图 `ImageGen`（在线通道）/ `ImageLocal`（本地扩散引擎）。
- `java/com/codeagent/local/tool/`：工具层（独立子包，不依赖 Agent 内部状态）。`Tools` 是登记表，每个工具实现 `Tool` 接口，`ToolCtx` 给工具它真正需要的东西（工作区、设置、浏览器、跑代码）。`SafePath` 把所有文件路径钳在工作区内，`DocText` 负责 Office 取字。
- `jni/`：`llama_jni.cpp` + `CMakeLists.txt`，链接 llama.cpp 与 `mtmd`。
- `jni_audio/`：`whisper_jni.cpp` + `CMakeLists.txt`，链接 whisper.cpp。
- `res/`：布局、颜色、图标、导航样式。
- `assets/alpine.tar.gz`：沙箱 rootfs；`assets/easylistchina.txt`：广告规则。
- `AndroidManifest.xml`：版本 `0.3.92` / versionCode `392`，`minSdk 24`、`targetSdk 35`，`extractNativeLibs="true"`（原生库要解压成实体文件才能执行）。

## AI 能做的事（指令）

在对话里发这些指令，都是真操作，不是口头描述：

| 指令 | 作用 |
| --- | --- |
| `<<SEARCH: 词>>` / `<<RESEARCH: 具体问题>>` / `<<FETCH: 网址>>` | 联网检索 / 打开网页读正文 |
| `<<IMAGE: 描述>>` | 生成图片存进工作区（本地引擎优先） |
| `<<KB_SEARCH: 问题>>` | 查本地文档索引 |
| `<<LIST>>` / `<<READ: 文件>>` / `<<WRITE: 文件>>` / `<<RUN: 文件>>` | 列目录、读、整份写、执行 |
| `<<EDIT: 文件>>` | 只改一小段（json `{"old","new"}`，old 必须唯一），不整文件重写 |
| `<<EDITALL>>` | 多文件多处一起改，任一处不成立整批不写盘 |
| `<<FIND: *.py>>` / `<<GREP: 关键词>>` | 按名找、按内容搜（带行号） |
| `<<STAT: 文件>>` / `<<MOVE: 源 -> 目标>>` / `<<DEL: 文件>>` | 文件信息、移动改名、删除（进回收站 `.trash`，可找回） |
| `<<DOC: 文件>>` | 抽 docx / xlsx / pptx 里的文字与表格（PDF 明确不支持） |
| `<<IMGEDIT: 图>>` | 裁剪、缩放、旋转、转灰度、加水印、转格式 |
| `<<SAY: 文字>>` | 合成语音文件存进工作区（系统语音引擎，离线） |
| `<<RENDER: 网址>>` | 用内置浏览器真跑脚本再取正文，加 ` shot` 顺带截首屏 |

`RENDER` 与 `SAY` 在设置页「生成与媒体」有独立开关，关掉后指令会被直接拒绝并说明原因。

## 0.3.95 改了什么

- 保存设置时的"取值 + 上下限夹取"规则原来散在设置页二十二处，各自写一遍 Math.max/Math.min。现在收敛成一个统一的规则类，改某个字段的取值范围只改一处。
- 三条原有承诺保持不变：页面没打开过时用已存值（不拿默认值冲掉调好的参数）、输入框清空或填错也用已存值（不手滑清零）、只保证值在合法区间不按机型加天花板。
- 规则层是纯计算，在电脑上跑了等价性对照：二十个整数字段各十一种输入、语音语速八组、六个边界情形，改前改后结果完全一致，零差异。
- 设置页的控件工厂（分组标题、说明文字、勾选框、输入框、按钮、保存条、状态格）抽成独立一层，样式只写一遍；以后要把某个设置页单独拆成文件，构建代码能直接复用这套控件。
- 设置页从 3059 行降到 2951 行。只搬代码、不改行为。
## 0.3.94 改了什么

- 联网研究里的正文清洗与相关度打分（判断导航/广告/模板噪音、切段、算关键词命中）抽成独立类，全是纯函数。
- 这类逻辑现在能在电脑上直接跑样例验证：垃圾行识别、模板噪音、引用消毒、近似重复、打分、切段都有实际用例跑过，不用等装机。
- 检索类从 2407 行降到 2122 行。只搬代码不改行为。

## 0.3.93 改了什么

- 主循环里的系统提示词抽成独立类，改提示词不再翻两千多行的主循环。
- 三条自检（代码运行、知识库、运行环境）抽成独立类，只依赖 Context，能单独调、单独测。
- 主循环从 2411 行降到 2246 行；工具层、提示词、自检、路径校验、文档取字都各自独立，互不牵连。
- 这版只搬代码不改行为：编译通过即等价，没有新增或删掉任何能力。

## 0.3.92 改了什么

- 新增上表后半段 11 条工具指令，手机端从 9 条指令扩到 20 条，补上电脑端已有的工程域与媒体域能力。
- 工具层独立成 `tool` 子包，新增工具只改登记表，不动主循环。
- 文件路径统一走 `SafePath` 校验，越出工作区的一律拒绝（含 `..`、盘符、符号链接逃逸）。
- 删除不再真删，统一进 `.trash` 回收站。
- Office 取字抽成纯 Java 的 `DocText`，在电脑上就能跑解析测试，不必装机才发现错。
- 修 `EDIT` 类指令的正文被流式截断的问题（提示词正文没生成完就执行）。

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
