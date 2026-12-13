# AI 码匠（AI Coder）

> 跑在 Android 手机上的本地 AI 编程助手。模型在本机推理，代码工作区、联网检索、语音和 API 服务都在一个 APK 里，不依赖云端服务器。

- 包名：`com.codeagent.local`
- 版本：`0.1.8`（versionCode 158）
- 平台：Android 7.0+，`arm64-v8a`
- 推理引擎：llama.cpp 1.1.1（静态链接，含 mtmd 多模态）
- 语音引擎：whisper.cpp 1.9.6

## 0.1.8 说明

- 把此前只停留在仓库源码里的修复真正打进 APK：模型文件管理后台扫描不再卡死；锚词检索保留完整中文短语、不再切二元碎片；会话回收站支持单条彻底删除与清空。
- 重新构建 `arm64-v8a` 调试包，versionCode `158` / versionName `0.1.8`，可覆盖 0.1.7 安装。

## 0.1.7 说明

- 「设置 → 模型文件管理」的目录扫描移到后台线程：打开页面立即显示，不再等 `files/models` 遍历完；模型文件很多时也只展示体积最大的前 100 个，避免一次性创建过多卡片。
- 新增本地知识库工具命令 `<<KB_SEARCH: 问题>>`：只检索用户自己的本地文档，返回 `[K1]` 编号证据；与联网 `[1]` 证据分开，减少两套编号混用。
- 保留 0.1.6 的流式刷新合并、仅在用户停留底部时自动跟随、以及“被驳回草稿不凭空消失”的处理。
- 版本号 `0.1.7` / versionCode `156`，可直接覆盖 `0.1.6`。

## 0.1.3 说明

- 修复「设置 → 模型文件管理」打开卡死：进入页面不再同步读取 GGUF 头和内存预算，改为“重新评估”按需在后台线程执行，读取期间文件列表立即可用。
- 会话回收站补齐管理能力：删除会话时保留的副本现在能在「设置 → 数据与清理 → 会话回收站」里看到标题、条数和删除时间，可恢复、单条彻底删除或清空回收站；彻底删除前二次确认，文件名做严格校验，挡掉目录穿越。
- 版本号 `0.1.3` / versionCode `152`，可直接覆盖 `0.1.2`。

## 0.1.2 说明

- 修复回答末尾出现「编号」两个字：提示词原来把引用格式写成占位符，小模型会原样照抄；现在只给 `[1]` 这种真实示例，并在最终回答展示前清理照抄的占位符和句末裸词，代码块内的内容不改。
- 顶栏定位到 `AI 码匠` 顶部 y=120 附近：按系统 inset 再上提 7.5dp，第二行首条消息随之上移。
- 版本号 `0.1.2` / versionCode `151`，可直接覆盖 `0.1.1`。

## 0.1.1 说明

本版是 v149 全项目审计修复版的**发布整理版**：功能逻辑与 v149 一致，版本号调整为 `0.1.1`，补齐开源仓库所需的 README、构建脚本、`.gitignore` 和上游源码拉取脚本。没有把“未验证的能力”写进说明。

## 能做什么

- **本地推理**：直接加载 `.gguf`，支持 Q4/Q6/Q8、MoE 与投影器；默认 `n_ctx=16384`、6 线程，参数按设备内存动态给出的上限调整，不写死。
- **多模态**：接入 llama.cpp 的 `mtmd`，可发图片给支持视觉的模型（需另配 `mmproj` 投影器）。
- **智能体工具链**：搜索、抓网页、列目录、读文件、写文件、执行沙箱命令；有步数上限、重复命令检测和中断按钮。
- **代码工作区**：多文件编辑、保存、删除、刷新；可把当前文件交给 AI 解释、查错、加注释。
- **联网检索**：360、Bing、DuckDuckGo、Hacker News、Stack Overflow、GitHub API 多路并发；支持同引擎翻页与 RSS 补量，结果去重后按来源计分。
- **一手源优先**：版本/仓库类问题直接查 GitHub Releases；技术文档优先开发者官网，不靠二手摘要。
- **广告与垃圾拦截**：内置 EasyList China 规则，支持域名拦截、路径规则和例外处理；搜索结果有站点黑名单与正文噪音清洗。
- **回答校验**：检查引用链接是否来自本轮真实抓取、是否同域超量、是否有空结果；配 `Ledger` 记录证据链，避免“看起来查了其实没查”。
- **模型适配评估**：按 GGUF 头里的层数、KV 头数、头维、原生上下文上限，结合设备可用内存，算出当前上下文/线程是否合适，给出星级和可撑上下文上限。
- **语音**：录音转写（whisper.cpp）、系统 TTS 朗读；音频解码在本地完成。
- **OpenAI 兼容 API**：本机 `11434` 端口提供 `/v1/models`、`/v1/chat/completions`，默认只监听 `0.0.0.0` 的局域网访问，可设 Bearer token。
- **备份/恢复**：会话、设置、工作区打包为 zip 导入导出，导入有路径穿越校验、清单校验和单条目 64MB 上限。
- **沙箱**：Alpine rootfs + proot，命令在应用私有目录内运行；解包有 canonical 路径边界检查。
- **会话管理**：多会话分开保存、单独删除、回收站；支持重命名与导出。

## 搜索能力的真实边界

| 通道 | 状态 | 说明 |
|---|---|---|
| 360 搜索 | 可用 | 真机自检 5 条 / 821ms |
| Bing | 可用 | 5 条 / 417ms；另走 `bing2` 翻页与 `bingrss` |
| DuckDuckGo | 可用 | 5 条 / 857ms，部分网络下需代理 |
| Hacker News | 可用 | 5 条 / 702ms，走官方 Algolia API |
| Stack Overflow | 可用 | 5 条 / 936ms，走官方 API |
| GitHub | 可用 | 仓库搜索 + Releases API 一手源 |
| Google 网页 | 受限 | 直连返回 JS 挑战页，未做绕验证；保留在浏览器里手动打开 |
| 百度 / 搜狗 | 已移除 | 移动页解析长期 0 条，按“不行就不要”去掉，旧配置自动迁移到 360 |

“可用”指本机荣耀 PTP-AN10 / Android 17 上的真实请求结果，不等于所有网络环境都稳定。搜索引擎改版会失效，代码里保留了 HTTP 与 WebView 两条抓取路径。

## 构建

### 依赖

- Windows 10/11 + PowerShell 7
- JDK 17（默认找 `tools\jdk\jdk-17.0.21.1+2`，也可设 `JAVA_HOME`）
- Android SDK：platform 35、build-tools 35.0.0、NDK 27、CMake 3.22（默认找 `sdk\`，也可设 `ANDROID_SDK_ROOT`）
- Python 3
- 原生源码：运行 `tools\fetch_src.ps1` 自动拉 llama.cpp `v1.1.1` 与 whisper.cpp `v1.9.6`

### 命令

```powershell
# 1. 拉原生源码（约 240MB，只拉 tag 快照）
powershell -ExecutionPolicy Bypass -File tools\fetch_src.ps1

# 2. 编译原生库 + Java + 打包签名
powershell -ExecutionPolicy Bypass -File build.ps1

# 只改了 Java/资源、原生库已存在时，跳过 native 重编
powershell -ExecutionPolicy Bypass -File build.ps1
```

产物：`build\out\AI-Coder-debug.apk`。首次构建若没有 `debug.keystore`，`pack_apk.py` 会自动生成一个调试签名；正式发布请换成自己的 keystore，并设置 `CODEAGENT_KEYSTORE`。

### 目录

```
proj/                 Android 工程（Java 源码、res、JNI、assets）
  java/com/codeagent/local/   42 个 Java 类
  jni/llama_jni.cpp          llama.cpp JNI
  jni_audio/whisper_jni.cpp  whisper.cpp JNI
  assets/alpine.tar.gz       Alpine rootfs（沙箱用，17MB）
tools/build.py         aapt2 → javac → d8
tools/pack_apk.py      zip → zipalign -P 16 → apksigner
tools/fetch_src.ps1    拉取上游原生源码
assets/libs/           proot / talloc / shmem 预编译库
```

## 已知限制

- 只编了 `arm64-v8a`；x86 模拟器装不上。
- 冷启动首次解析 4GB 级 GGUF 头约 9 秒，之后走磁盘缓存。
- 本地 `/v1/chat/completions` 的 `usage` 字段暂为 `null`，客户端不能依赖 token 计数。
- 视频生成未实现；图片生成依赖外部服务，不在本地链路。
- AdBlock 的 `#@#` 例外规则仍未完整支持。
- 沙箱依赖 proot，部分 Android 17 设备对 `exec` 有限制，首次运行可能需要在设置里重新解压 rootfs。

## 隐私

本地模式下推理完全离线，对话不出手机。只有主动搜索/抓页或调用云端 API 时才联网；云端 API Key 只存本机 `SharedPreferences`，不会写进日志或备份以外的位置。仓库不包含任何用户数据、模型权重或签名密钥。

## 许可

仓库暂未附加开源许可证。代码、截图和第三方组件（llama.cpp、whisper.cpp、Alpine、EasyList China）各自遵循其上游许可；使用前请自行确认。
