# 0.1.91 真实验证记录

验证时间：2026-12-16，本机 Windows 11 / 12 核 / 15.9GB 内存 / 无 GPU。
所有结论均来自本机真实进程与真实 HTTP 请求，不是单测桩。

## 1. 第三方 MCP 客户端（官方 SDK）

- 客户端：`@modelcontextprotocol/client@2.4.0`，独立进程，stdio 连接 `D:\codeagent\pc\scripts\mcp-server.js`。
- `tools/list` 返回：`deep_research`。
- `tools/call` 参数：`depth=1, max_sources=1, critic_rounds=0, kb_results=0`。
- 结果：`isError=false`，耗时 `138871 ms`，返回完整 Markdown 研究报告与 JSON 文件。
- 说明：官方 MCP Inspector CLI 的 `tools/call` 默认 60 秒超时，长研究任务会被截断；这是客户端超时，不是服务端失败。第三方 SDK 客户端把超时设为 600 秒后成功。

复现：

```powershell
$env:PATH='C:\Windows\System32;D:\codeagent\pc\runtime\node;'+$env:PATH
node D:\codeagent\tmp\mcp-thirdparty-client.mjs
```

## 2. 真实重排服务

- 服务：`runtime\llama\llama-server.exe`
- 启动参数：`--rerank --pooling rank -c 4096 -b 2048 -ub 2048 -t 12`
- 正确权重：`D:\codeagent\dl\Qwen3-Reranker-0.6B-causal.Q8_0.gguf`（来自 `zhiqian99/Qwen3-Reranker-0.6B-GGUF-llama_cpp`，带 yes/no 分类头）
- 请求：

```json
{"query":"llama.cpp 怎么在 Windows 上编译","documents":["llama.cpp Windows CMake 编译教程，使用 MSVC 或 Clang。","今天天气不错，适合出门散步。","如何在 Linux 上安装显卡驱动"]}
```

- 响应：`index=0` 得分 `0.9998673796653748`；`index=2` 得分 `0.00011366906255716458`；`index=1` 得分 `2.9299018933670595e-05`。排序正确。

### 错误权重对照

`mradermacher/Qwen3-Reranker-0.6B-GGUF` 的 Q8_0 能启动、`/health` 为 ok，但同一请求返回：

```json
{"results":[{"index":1,"relevance_score":1.2046220376760175e-07},{"index":0,"relevance_score":3.2574501429571967e-10},{"index":2,"relevance_score":2.3294113860039545e-10}]}
```

三个分数都接近 0，且不相关文档排第一。原因是该转换丢了分类头；0.1.91 已把默认推荐链接替换为带分类头的仓库，并加回归测试锁死。

### 应用链路

`research.collect` 配置 `rerankUrl=http://127.0.0.1:18087/v1/rerank` 后真实调用重排，返回条目分数为 `111.68 / 111.58 / 111.48 ...`（重排分 ×100 + 规则分），服务端日志出现 16 个并发 rerank task，证明不是只测了独立 curl。

## 3. 真实 SearXNG

- 来源：GitHub `searxng/searxng` master 源码，Python 3.12 虚拟环境。
- Windows 兼容：SearXNG 的 `valkeydb.py` 导入 `pwd`，Windows 没有该模块；本次在源码根加最小 `pwd.py` 桩后启动（仅验证用，不进入交付包）。
- 配置：`127.0.0.1:8088`、`formats: html + json`、`limiter: false`，启用可用的 `360search`，禁用超时的 `duckduckgo / google cse / google`。
- 直接请求：`GET /search?q=llama.cpp&format=json&categories=general` → HTTP 200，`results=7`，`unresponsive_engines=[]`。
- 应用适配器：设置 `searxngUrl=http://127.0.0.1:8088`，`research.collect` 返回 `searxng ok=true count=6 ms=535`，最终 5 条来源。
- 抓取失败记录：`cloud.tencent.com`、`blog.csdn.net`（HTTP 521）。这属于目标站点反爬/网络问题，应用按既有回退保留搜索结果，不伪造正文。

## 4. 模型下载链接

逐个 `HEAD` 校验，以下均 200：

- `unsloth/Qwen3.5-9B-GGUF` 的 Q4_K_M、Q8_0、mmproj-F16
- `unsloth/Qwen3.6-27B-GGUF` Q8_0
- `unsloth/Qwen3-Coder-Next-GGUF` Q4_K_M
- `unsloth/Qwen3.5-397B-A17B-GGUF`、`unsloth/Qwen3-Coder-480B-A35B-Instruct-GGUF`、`unsloth/Kimi-K2.5-GGUF`
- `Qwen/Qwen3-Embedding-0.6B/4B/8B-GGUF` 直链
- `mradermacher/Qwen3-Reranker-4B-GGUF` 直链（可用，但分类头仍建议用带 `-llama_cpp` 的转换）
- `zhiqian99/Qwen3-Reranker-0.6B-GGUF-llama_cpp` Q8_0
- `ebasking/Qwen3-Reranker-8B-GGUF-llama_cpp` Q8_0
- `Qwen/Qwen-Image-2.1`、`Wan-AI/Wan2.2-T2V-A14B`、`Lightricks/LTX-2.3`

失败并已修复：

- `Qwen/Qwen3-Reranker-0.6B-GGUF` → 401，已移除。
- 所有 `huggingface.co` 直链 → 本机超时，已统一改为 `hf-mirror.com`。

## 5. 干净路径/工具链

- `test/toolchain.test.js` 在随机临时目录内构造 `tools/jdk/jdk-17`、`sdk/build-tools/35.0.0`、`platform-tools/adb`、`local.properties`、`gradlew.bat`，不依赖任何本机固定盘符，自动发现并注入 `JAVA_HOME / ANDROID_HOME / ANDROID_SDK_ROOT / PATH / GRADLE_USER_HOME`。
- 缺失 JDK/SDK 时返回明确 warnings，不抛异常、不猜路径。
- 结论：路径解析是动态的；但“另一台全新 Windows 机器”本次没有第二台物理机可测，因此只做了同机临时目录的干净环境模拟，不把它冒充成真机迁移验证。

## 6. 前台深度研究（0.1.91）

- 在 0.1.91 窗口内新建对话，输入“深度研究：llama.cpp 在 Windows 上编译需要哪些工具？只回答两句话，并带来源引用。”，点击发送。
- 界面真实显示：模型加载 → `deep_research · 执行中` → planner 3 个子问题 → 3 个 reader 各 6 条来源 → 证据汇总 6 条 → critic 1 轮 → 生成报告 → `✓ 引用已核验` → 完成。
- 耗时 464 秒，报告文件：`C:\Users\Administrator\AppData\Roaming\AICoder\research\20261216092548-深度研究-llama-cpp-在-Windows-上编译需要哪些工具-只回答两句.md`。
- 结论正文真实存在（会话 JSON 中保存），但内容为“现有 6 条证据不足，无法完成”，属于模型对证据质量的诚实判断；本次没有伪造结论。
- 同时发现 UI 问题：长研究完成后自动贴底，只显示轨迹和来源，结论在视口上方，看起来像没有回答。0.1.92 已修复：长回答完成时回到回答开头，短回答仍贴底，用户手动上翻不会被强制拉回。0.1.93 进一步覆盖“重新打开历史长会话”，打开即显示结论开头。

## 7. 未完成/环境限制

- Docker / WSL 容器隔离：本机均未安装，未实现，也未在 UI 假装可用。
- APK 与 PC 功能对齐：尚未完成，最新 APK 仍是旧版本。
- 手机文件夹 GGUF 扫描：用户此前明确说“先不管手机链接”，本次未做。

## 8. GitHub-only 研究整治（0.1.94–0.1.98）

真实失败（0.1.94 前台）：只启用 `github` 来源，提问“llama.cpp 在 Windows 上编译用什么工具”，planner 3 个子问题里 2 个 0 来源，最终只有 2 条不相关仓库（`Helldez/BigMoeOnEdge`、`QwenAudio/Fun-ASR`），回答引用不存在的 `[3]`。

已定位并修复：

- GitHub 仓库搜索先搜整句会被“简介里提一句”的周边工具挤掉。改为先按项目名 `in:name` 精确搜，`llama.cpp MSVC` 稳定命中 `ggml-org/llama.cpp`；主仓库排第一。
- README 只截前 5000 字，而回答每条来源只读前 1200 字，构建细节在后面。现在顺着 README 的 `docs/build.md` 抓正文，并把 Windows/MSVC/CMake 关键行前置为 `【关键摘录】`。
- 无令牌时 GitHub API 60 次/小时，连续抓 README 会 403。设置里的 GitHub Token 同时用于搜索和正文抓取；本次已配置。
- 4B 规划模型把 `llama.cpp` 写成 `llamma.cpp`，整条检索跑偏。`normalizePlan` 对带 `. _ -` 的技术名做 1 字符纠错，并以用户原问题写法为准。
- SSE 的 done.text 为空时，界面会停留在轨迹。完成 600ms 后读取已落盘会话正文回填 `body`，再滚到正文开头；历史会话打开同样定位到结论。`####` 小标题也正常渲染。

0.1.98 前台真实复测：

- 窗口 v0.1.98，提问“深度研究：llama.cpp 在 Windows 上应该用 MSVC 还是 MinGW 编译？只回答三句话，并带来源引用。”
- 19:33 发送，19:41:35 完成，耗时 486690ms；planner 检索词已全部是 `llama.cpp`，第 1 条来源 `ggml-org/llama.cpp · LLM inference in C/C++`。
- 7 条来源；引用校验 `ok=true`，cited=[1,4]，invalid=[]，domains 仅 github.com×2，无 over-domains。
- 界面完成瞬间直接停在“研究结论”，正文可见：同时支持 MSVC 与 MinGW，MSVC 走官方 CMake/Visual Studio，MinGW 需 mingw-w64；没有再出现“只看得到轨迹和来源”的情况。
- 报告：`C:\Users\Administrator\AppData\Roaming\AICoder\research\20261216114135-深度研究-llama-cpp-在-Windows-上应该用-MSVC-还是-Mi.md`。

## 9. 0.1.98 回归

- `npm test` 全量通过，包含 `search-adapters` 的 `in:name`、README+构建文档、`【关键摘录】`、主仓库 120 优先级断言。
- `node --check tools/deep_research.js core/research.js renderer/app.js` 通过。
- IPC 契约 85 handler / 77 调用 / 4 事件。
- 最终包 `D:\codeagent\pc\dist\AI码匠-0.1.98-win-x64.exe` 339078590 字节，`AI-Coder-0.1.98.exe` 同大小硬链接。


## 10. 0.1.98 全 40 工具真实回归（2026-12-16）

本轮把“40 个内置工具全量真实回归”的欠账补齐。所有结果来自工具真实执行，不是只跑单元测试；证据文件保存在 `D:\codeagent\tmp\tool-regression-0185`、`tool-regression-0199`、`tool-regression-0200`。

| 批次 | 工具数 | 检查数 | 覆盖工具 | 结果 |
|---|---:|---:|---|---|
| 基线 harness | 20 | 27 | audio_edit、binary_inspect、code_outline、dependency_audit、document_extract、edit_file、file_info、glob_files、grep_files、http_audit、http_request、kb_add、kb_list、kb_search、kb_remove、mcp_list、mcp_call、multi_edit、music_analyze、security_audit | 27/27 通过 |
| 扩展 harness | 13 | 18 | project_index、sandbox_doctor、tts_file、audio_transcribe、media_probe、image_edit、video_compose、video_edit、download_file、run_code、run_project、run_tests、task_ledger | 18/18 通过 |
| 生成/模型 harness | 5 | 10 | image_generate、video_generate、music_generate、translate_text、code_task | 10/10 通过 |
| APK 真实构建 | 1 | 1 | apk_build | 通过，产物 `D:\codeagent\build\out\AI-Coder-debug.apk` 29.45 MB |
| 研究前台复测 | 1 | 1 | deep_research | 0.1.98 前台已完成，486690ms，7 条来源，引用校验通过 |

关键实测细节：

- `audio_transcribe`：Windows 离线 TTS 生成 4.8 秒中文音频，内置 sherpa-onnx Paraformer 离线转写为“这是一段本地语音回归测试编号七三九一”，耗时 1813ms。没有调用云端语音服务。
- `image_edit` → `video_compose` → `video_edit` → `media_probe` 串联：真实生成 64×64 PNG、320×240 H.264 4 秒视频、1 秒裁剪视频，`media_probe` 读出 `width=320 height=240`。
- `download_file`：用本机 127.0.0.1 临时 HTTP 服务返回 64KB 固定内容，落盘大小逐字节核对一致。
- `run_code` / `run_project` / `run_tests`：真实在沙盒执行 Node 代码和 `npm test`，均返回 `TEST-OK-7391`，退出码 0。
- `task_ledger`：完整走完建账 → 检查点 → `node accept.js` 真实验收 → 关闭 → 列表；验收证据绑定真实命令，不是模型自述。
- `image_generate`：首次被 Pollinations 免费通道 402 限流（每网络 45 秒 1 张），等待窗口后真实返回 13.7KB JPG；失败时会降级为本地示意图并明确说明，不冒充 AI 生图。
- `video_generate`：用已有两张图生成 2 画面、无旁白 mp4，真实落盘 4356 字节。
- `music_generate`：本机没有安装 MusicGen/ACE-Step，本轮用本地 mock 服务验证完整 HTTP POST 契约、音频落盘和 15.7KB WAV 产物；真实音乐模型仍需要用户配置服务地址，未伪造音频。
- `translate_text`：真实启动 Qwen3.5-4B Q8 主模型，英译中返回“构建已通过。保持 API 不变。”；写文件入口也通过。
- `code_task` 基础链路：真实模型输出 planner/coder/reviewer 结果，默认 `apply=false` 不改盘。另做完整闭环：`force=true` 写入 `sum.js` + `test.js`，reviewer 复审 pass，`npm test` 退出码 0，输出 `TEST-SUM-OK`；证据 `D:\codeagent\tmp\code-task-full-0201\evidence.txt`。
- `apk_build`：真实调用 `D:\codeagent\build.ps1`，JDK `E:\android-toolchain\jdk-17.0.21.1+2`、SDK `D:\codeagent\sdk`，签名后产出 29.45MB debug APK。

新增可重复执行的脚本：

- `npm run tools:regression`：基线 20 工具。
- `npm run tools:regression:extended`：扩展 13 工具。
- `npm run tools:regression:generative`：生成/模型 5 工具（会临时启动本地 llama.cpp，跑完停止）。
- `npm run tools:regression:all`：依次跑三批。

仍未随包开箱即用的外部依赖：SearXNG、reranker、MusicGen/ACE-Step、Docker/WSL。它们不是“代码没写”，而是需要用户自建服务或安装运行时；工具在未配置时会明确报错，不会伪造结果。

补充：专用 ASR 子模型也做了真实测试（不是只测内置 sherpa）：

- `audio_transcribe` 指定 `engine=asr`，启动设置里的 `Qwen2.5-Omni-3B-Q4_K_M` + `mmproj-omni-q8`，对同一段中文 TTS 返回“这是一段本地语音回归测试，编号7391。”，引擎返回“专用语音模型”。
- 该路径跑完已确认 18084 端口释放，没有残留推理进程。
