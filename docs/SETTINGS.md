# 设置项分类与生效点（0.1.16）

默认值集中在 `core/settings-schema.js`；`core/store.js` 只负责合并与持久化。UI 必须收集的字段由 `npm run audit` 自动核对，避免“后端有设置、界面没有入口”。

## 模型

| 字段 | 默认 | 作用 |
|---|---:|---|
| `modelDirs` / `chatModel` / `mmproj` / `embeddingModel` | — | 模型目录与选择 |
| `auxModel` / `auxMmproj` / `auxCtx` / `auxPort` / `auxLoadTimeoutSec` / `auxTimeoutSec` | 空 / 8192 / 18081 / 300 / 180 | 辅助多模态模型（图片、音频）；留空不启动 |
| `mediaEngine` | auto | 图片理解路由：auto=主模型有 mmproj 用主模型，aux=强制辅助模型，main=强制主模型 |
| `searchModel` / `searchMmproj` / `searchCtx` / `searchPort` / `searchLoadTimeoutSec` / `searchTimeoutSec` | 空 / 8192 / 18082 / 300 / 180 | 联网研究 planner 模型（Fathom-Search）；留空回退主模型 |
| `searchPlanner` | auto | auto=配了 searchModel 就用它拆题，main=始终主模型 |
| `ctx` / `gpuLayers` / `threads` / `batch` | 16384 / -1 / 0 / 0 | `ctx=0` 使用模型原生上下文（本模型 262144，内存占用大、速度慢）；`threads=0` 由物理核+2 智能选择（本机 8）；`gpuLayers=-1` 有 GPU 时全量 offload |
| `port` | 18080 | 本机 chat 服务起始端口；占用时自动找下一个 |
| `embedCtx` / `embedBatch` | 1024 / 512 | 嵌入模型上下文与批大小 |
| `modelScanDepth` / `modelScanLimit` | 12 / 2000 | 模型扫描深度与数量 |
| `modelLoadTimeoutSec` / `modelStopTimeoutSec` | 600 / 5 | 加载超时、旧进程等待退出 |
| `reasoningBudget` | -1 | 思考 token 预算；-1=不限，0=关闭。Qwen3.5 关闭深度思考时还会自动加载预闭合 `</think>` 的外置模板，避免先生成整段思考 |
| `provider` / `remoteBase` / `remoteKey` / `remoteModel` | local / 空 | 本地或 OpenAI 兼容远程通道 |
| `autoStart` | false | 启动时自动加载本地模型 |

## 生成与上下文

| 字段 | 默认 | 作用 |
|---|---:|---|
| `temperature` / `topP` / `topK` / `repeatPenalty` | 0.7 / 0.9 / 40 / 1.05 | 采样参数 |
| `maxTokens` / `minAnswerTokens` | 0 / 768 | 最大生成；空回答重试预算取两者较小值 |
| `deepThinking` / `showThinking` | false / true | 思考开关与展示 |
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

## 执行与媒体

| 字段 | 默认 | 作用 |
|---|---:|---|
| `allowCodeExec` / `codeTimeoutSec` | false / 120 | 代码执行开关与超时 |
| `apkProjectDir` / `apkTask` / `apkBuildTimeoutSec` | 空 / assembleDebug / 1800 | APK 构建 |
| `downloadCapMb` | 0 | 下载上限；0=按磁盘余量 |
| `imageApiUrl` / `imageApiKey` / `imageApiModel` / `imageSampler` | 空 / Euler a | SD WebUI |
| `imageFallback` / `imageFallbackModel` / `imageFallbackKey` | true / flux / 空 | 免密在线图像 |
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

## 内部字段

`version`、`modelDirs`、`workspace`、`theme`、`toolPack` 属于内部/运行时字段，不要求出现在普通设置控件中；`workspace` 由“工作区与数据”里的选择按钮修改。
