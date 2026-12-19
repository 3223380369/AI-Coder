# 设置项分类与生效点（0.1.16）

默认值集中在 `core/settings-schema.js`；`core/store.js` 只负责合并与持久化。UI 必须收集的字段由 `npm run audit` 自动核对，避免“后端有设置、界面没有入口”。

## 模型

| 字段 | 默认 | 作用 |
|---|---:|---|
| `modelDirs` / `chatModel` / `mmproj` / `embeddingModel` | — | 模型目录与选择 |
| `rerankModel` / `rerankCtx` / `rerankPort` / `rerankLoadTimeoutSec` / `rerankTimeoutSec` | 空 / 0 / 18090 / 300 / 20 | 本地重排模型；端口 0=系统分配，上下文 0=按模型推导；首次联网检索自动启动 |
| `rerankAutoStart` / `rerankUrl` | true / 空 | 检索时自动启动本地重排；`rerankUrl` 填外部地址时优先用外部，留空用本地模型 |
| `auxModel` / `auxMmproj` / `auxCtx` / `auxPort` / `auxLoadTimeoutSec` / `auxTimeoutSec` | 空 / 8192 / 18081 / 300 / 180 | 辅助多模态模型（图片、音频）；留空不启动 |
| `mediaEngine` | auto | 图片理解路由：auto=主模型有 mmproj 用主模型，aux=强制辅助模型，main=强制主模型 |
| `searchModel` / `searchMmproj` / `searchCtx` / `searchPort` / `searchLoadTimeoutSec` / `searchTimeoutSec` | 空 / 8192 / 18082 / 300 / 180 | 联网研究 planner 模型（Fathom-Search）；留空回退主模型 |
| `searchPlanner` | auto | auto=配了 searchModel 就用它拆题，main=始终主模型 |
| `ctx` / `gpuLayers` / `threads` / `batch` | 16384 / -1 / 0 / 0 | `ctx=0` 按模型体量和当前内存自动推荐；`threads=0` 由物理核+2 智能选择（本机 8）；`gpuLayers=-1` 仅在 `llama-server --list-devices` 有可用后端时全量 offload，纯 CPU 构建自动归零 |
| `port` | 18080 | 本机 chat 服务起始端口；占用时自动找下一个 |
| `embedCtx` / `embedBatch` | 1024 / 512 | 嵌入模型上下文与批大小 |
| `modelScanDepth` / `modelScanLimit` | 12 / 2000 | 模型扫描深度与数量 |
| `modelLoadTimeoutSec` / `modelStopTimeoutSec` | 600 / 5 | 加载超时、旧进程等待退出 |
| `reasoningBudget` | -1 | 自定义思考 token 预算；仅在 `thinkingBudgetPreset=custom` 时使用，-1=不限，0=关闭 |
| `thinkingMode` / `thinkingBudgetPreset` | auto / auto | 思考模式（auto/on/off）与预算预设（auto/off/minimal/low/medium/high/xhigh/max/custom）；auto 按模型和硬件推荐 |
| `reasoningEffort` / `reasoningFormat` / `reasoningPreserve` | default / deepseek / true | 推理强度（只有模板支持时生效）、思考内容格式、跨轮是否保留思考 |
| `provider` / `remoteBase` / `remoteKey` / `remoteModel` | local / 空 | 本地或 OpenAI 兼容远程通道 |
| `autoStart` | false | 启动时自动加载本地模型 |

## 生成与上下文

| 字段 | 默认 | 作用 |
|---|---:|---|
| `temperature` / `topP` / `topK` / `repeatPenalty` | 0.7 / 0.9 / 40 / 1.05 | 采样参数 |
| `maxTokens` / `minAnswerTokens` | 0 / 768 | 最大生成；空回答重试预算取两者较小值 |
| `deepThinking` / `showThinking` | false / true | 旧版布尔开关（会自动迁移到 `thinkingMode`）与是否显示思考过程 |
| `agentSteps` / `toolFailLimit` | 8 / 2 | 智能体步数与连续失败收尾阈值 |
| `contextFill` / `promptReserve` / `singleMessageRatio` | 0.9 / 1800 / 0.45 | 上下文预算、系统/工具保留、单条消息占比 |
| `systemPrompt` | 内置提示 | 系统提示词 |

## 工具

| 字段 | 默认 | 作用 |
|---|---:|---|
| `toolPackUrl` / `toolPackMaxFiles` / `toolPackMaxMb` | 空 / 30 / 2 | 远程工具清单、文件数、单文件上限 |
| `toolSchemaLimit` / `toolPromptChars` | 6 / 120 | 扩展工具 schema 数量上限（核心 6 个始终保留；0=全部）、工具说明截断字数（0=全文） |
| `toolOutputCap` | 24000 | 回填给模型的工具输出上限；0=不截断 |
| `writeCapMb` / `listCap` | 2 / 300 | 写入与目录列表上限 |
| `codeMaxFiles` | 500 | 代码大纲最多文件；0=不限 |
| `deepResearchDepth` / `deepResearchSources` | 5 / 10 | 研究子问题数、每个子问题来源数；0=不限。直接“深度研究”入口也遵守这两个值，不再写死 3 个子问题/6 条来源 |
| `searchPages` / `searchMaxPages` | 2 / 5 | 每路翻页数与最多抓取页；最终入选来源数由 `deepResearchSources` 决定，两者不再互相截断 |

## 专用子模型

每个角色都可以独立选模型、mmproj、上下文、端口和超时；上下文 0 表示按模型原生上下文与可用内存推导，不写死上限。专用模型只在对应能力被调用时启动。

| 角色 | 字段 | 说明 |
|---|---|---|
| 视觉读取 | `visionEngine` / `visionModel` / `visionMmproj` / `visionCtx` / `visionPort` / `visionLoadTimeoutSec` / `visionTimeoutSec` | auto/main/aux/vision；主模型有同家族 mmproj 时优先复用，否则可复用辅助多模态或独立视觉模型 |
| 语音转写 | `asrEngine` / `asrModel` / `asrMmproj` / `asrCtx` / `asrPort` / `asrLoadTimeoutSec` / `asrTimeoutSec` | auto/local/sherpa/asr/aux；auto 有本地 audio.cpp 模型就优先，否则专用模型，再回退内置 Paraformer |
| 本地语音转写 | `asrLocalRuntime` / `asrLocalModel` / `asrLocalModelDir` / `asrLocalFamily` / `asrLocalBackend` / `asrLocalThreads` / `asrLanguage` / `asrLocalVad` / `asrLocalTimeoutSec` | audio.cpp + Qwen3-ASR 等 GGUF；模型留空自动扫描 `models/asr` 与 `dl/asr`，后端 `auto` 按真实设备选择 |
| 翻译 | `translateEngine` / `translateModel` / `translateMmproj` / `translateCtx` / `translatePort` / `translateLoadTimeoutSec` / `translateTimeoutSec` | auto/main/translate；auto 有专用模型用专用，否则主模型 |
| 音乐理解 | `musicEngine` / `musicModel` / `musicMmproj` / `musicCtx` / `musicPort` / `musicLoadTimeoutSec` / `musicTimeoutSec` | auto/aux/music；可独立选音频多模态模型，留空复用辅助模型 |
| 音乐生成 | `musicGenUrl` / `musicGenKey` / `musicGenModel` / `musicGenFormat` / `musicGenTimeoutSec` | 接 MusicGen / ACE-Step / 自建 HTTP；未配置时明确报错 |
| 本地音乐生成 | `musicLocalRuntime` / `musicLocalModel` / `musicLocalFamily` / `musicLocalBackend` / `musicLocalThreads` / `musicLocalSteps` / `musicLocalDurationSec` / `musicLocalTimeoutSec` / `musicLocalMemSaver` | audio.cpp + ACE Music/ACE-Step 等 GGUF；运行时留空自动找 `runtime/audio`，后端 `auto` 交给引擎按真实设备选择 |
| 语音合成 | `ttsEngine` / `ttsApiUrl` / `ttsApiKey` / `ttsApiModel` / `ttsVoice` / `ttsFormat` / `ttsApiTimeoutSec` | auto/local/sapi/api；auto 本地 Qwen3-TTS 优先，其次 OpenAI 兼容 `/audio/speech`，最后系统语音 |
| 本地语音合成 | `ttsLocalRuntime` / `ttsLocalModel` / `ttsLocalModelDir` / `ttsLocalFamily` / `ttsLocalBackend` / `ttsLocalThreads` / `ttsLocalVoice` / `ttsLocalInstruct` / `ttsLocalSpeed` / `ttsLocalTimeoutSec` / `ttsLocalMemSaver` | audio.cpp + Qwen3-TTS/CosyVoice3 等 GGUF；内置 9 个 Qwen3 音色，可写风格指令；模型留空自动扫描 `models/tts` 与 `dl/tts` |
| 图片生成 | `imageEngine` + 原有 `imageApi*` / `imageFallback*` | auto/sdwebui/pollinations；与视觉读取完全分离 |

## MCP 工具

| 字段 | 默认 | 作用 |
|---|---:|---|
| `mcpServers` | 空 | MCP stdio 服务器 JSON 数组；每项含 `name` / `command` / `args` / `env` / `cwd`。留空不起进程 |
| `mcpTimeoutSec` | 300 | 初始化、工具列表和工具调用超时；按实际任务调整 |

启动和保存设置后会真实连接服务器、发现工具并注入 `mcp_<server>_<tool>` schema；也可用 `mcp_list` / `mcp_call` 手动检查。

## 执行与媒体

| 字段 | 默认 | 作用 |
|---|---:|---|
| `allowCodeExec` / `codeTimeoutSec` | false / 120 | 代码执行开关与超时 |
| `apkProjectDir` / `apkTask` / `apkBuildTimeoutSec` | 空 / assembleDebug / 1800 | APK 构建 |
| `downloadCapMb` | 0 | 下载上限；0=按磁盘余量 |
| `imageApiUrl` / `imageApiKey` / `imageApiModel` / `imageSampler` | 空 / Euler a | SD WebUI |
| `imageFallback` / `imageFallbackModel` / `imageFallbackKey` | true / flux / 空 | 免密在线图像 |
| `imageInfoChartLocal` | true | 中文信息图/图表优先生成 PNG 本地排版 |
| `imageMaxSide` / `imageMaxCount` / `imageMaxSteps` | 2048 / 4 / 150 | 图像边界；边长 0=不限 |
| `videoMaxWidth` / `videoMaxHeight` / `videoMaxFps` | 3840 / 2160 / 60 | 视频边界；0=不限 |
| `videoMaxDuration` / `videoMaxScenes` | 60 / 6 | 视频时长与分镜数 |

## 检索

| 字段 | 默认 | 作用 |
|---|---:|---|
| `searchEngine` / `searchSources` | bing / 六路 | 引擎与通道 |
| `searchPages` / `searchMaxPages` | 2 / 5 | 每路翻页、最多抓取页 |
| `searchRss` / `siteBlacklist` / `adblock` | true / 内置 / true | RSS 补量、黑名单、广告拦截 |
| `githubToken` / `proxy` | 空 | GitHub 限额与代理 |
| `useKb` | true | 对话自动用知识库 |

## 数据与接口

| 字段 | 默认 | 作用 |
|---|---:|---|
| `workspace` | 空 | 工作区；空时用应用数据目录 |
| `readCapMb` | 32 | 单文件读取上限；0=不限 |
| `backupWorkspace` / `backupWorkspaceCapMb` | false / 0 | 备份包含工作区与上限；0=不限 |
| `localApi` / `apiPort` / `apiHost` / `apiToken` | false / 11434 / 0.0.0.0 / 空 | OpenAI 兼容本地 API |
| `tts` | false | 回复语音朗读 |

## 专用模型与自检

| 字段 | 默认 | 作用 |
|---|---:|---|
| `visionEngine` / `visionModel` / `visionMmproj` | auto / 空 | 视觉读取独立路由与模型 |
| `asrEngine` / `asrModel` / `asrMmproj` | auto / 空 | 语音转写独立路由与模型 |
| `translateEngine` / `translateModel` | auto / 空 | 翻译独立模型；留空回退主模型 |
| `musicEngine` / `musicModel` | auto / 空 | 音乐理解独立模型 |
| `ttsEngine` / `ttsApiUrl` / `ttsApiModel` / `ttsVoice` | auto / 空 | TTS API 或 Windows 离线语音 |
| `imageEngine` | auto | 图片生成独立引擎 |
| `musicGenUrl` / `musicGenModel` / `musicGenFormat` | 空 / mp3 | 音乐生成外部服务 |
| `mcpServers` / `mcpTimeoutSec` | 空 / 300 | MCP stdio 服务器与超时 |

- 每个角色都有自己的 `*Ctx`、`*Port`、`*LoadTimeoutSec`、`*TimeoutSec`；上下文填 0 表示按模型原生上下文和内存自动推导。
- 视觉/语音/翻译/音乐另有 `*MaxTokens`：`0=推荐`、`-1=不限`、正数按用户值；视觉和音频的默认请求超时为 600 秒，给 CPU 预填充留足时间。
- 「自检专用模型」会按已保存设置真实加载并做一次最小推理，显示实际端口和耗时，测完自动卸载。
- CPU 线程：`0` 智能（物理核+2），`-1` 全部逻辑核，正数按用户值；超过逻辑核会明确报错。

## 内部字段

`version`、`modelDirs`、`workspace`、`theme`、`toolPack` 属于内部/运行时字段，不要求出现在普通设置控件中；`workspace` 由“工作区与数据”里的选择按钮修改。
