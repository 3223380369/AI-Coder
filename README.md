# AI 码匠 · 电脑版（Electron）

## 0.3.0 更新（模型思考类型识别 + 思考预算/强度 + 正文收敛）

- 新增 `core/thinking.js`：从 GGUF 的 `tokenizer.chat_template`、模型名和架构识别思考能力，而不是只看“深度思考”一个布尔值。区分混合思考、始终思考、无思考三类，识别 `enable_thinking`、`/think` 软开关、`reasoning_effort` 和“只能靠外置预闭合模板关闭”的 Qwen3.5。
- 新增设置：`thinkingMode`（自动/强开/关闭）、`thinkingBudgetPreset`（自动/关闭/256/1024/2048/4096/8192/不限/自定义）、`reasoningEffort`（模型默认/低/中/高/极高等）、`reasoningFormat`、`reasoningPreserve`。全部有 UI，不再只有后端字段；旧 `deepThinking` 自动迁移。
- 自动预算按模型参数量、上下文和 CPU/GPU 后端推荐，不用一个固定值锁死所有模型；用户手动值优先。纯 CPU 9B 推荐 512、4B 推荐 1024，GPU 可更高；始终思考模型会提示“无法真正关闭”。
- 生成上限有限时自动给正文留至少 30% 预算：例如 `maxTokens=96` 时 2048 思考预算被压到 68，避免思考吃掉全部 token 后正文为空。该钳制只限制本次思考预算，不改变用户设置的上限。
- 使用 llama.cpp 新版按请求字段 `thinking_budget_tokens`：改预算或让简单问答临时关思考不需要重启模型；实测同一个已加载服务先 `baseline` 只出思考（64 token 被预算截断），再 `thinking_budget_tokens=0` 立即返回“你好。”，`reasoning_content` 降到 23 字。
- 简单知识/解释类问题（如“用两句话说明二分查找”）不再误走完整智能体：不注入 3 千多 token 的工具提示，预填充从 3463 token 降到约 200 token；自动模式对该轮请求使用 0 思考预算，实测同一句从 90 秒仍无正文缩短到约 10 秒内给出正确正文，且不显示内部“预算已用完”提示。
- 本地中文信息图标题只取主题主干（遇到逗号/分号即截断），并按可用宽度自动缩小字号；避免“深圳南山区亲子周末攻略，第一张讲…”这类长标题从右侧被裁掉。
- 纯媒体长任务收尾会自动回填真实元数据：图片宽高、视频时长/分辨率/编码、同目录旁白时长；不再只给一个路径让用户自己查。
- 模型参数量缺失时按文件大小和量化位宽动态估算（Qwen3.5-4B Q8 → 4.20B，MiMo Q5 → 9.70B），自动推荐预算不再因 `parameter_count=0` 错算成 2048。
- 模型库显示“思考:混合/始终”徽标；模型评估输出思考家族、默认状态、支持的开关和自动推荐值；下拉里每个模型独立判断，不再全局套 Qwen 无思考模板。
- 真实前台/服务验证（MiMo Q5、Qwen3.5-4B Q8、Spark X2.6-4B Q8）：
  - MiMo 关闭思考：短问候 4 token 返回“你好。”，`reasoning_content` 为空；但同一文件回答二分查找出现 “对子对子…” 重复退化，判定该 9B Q5 文件在本机不适合作为默认主模型。
  - Qwen3.5-4B 关闭思考：69 token 正常解释二分查找；自动+低预算：127 字思考 + 34 字正文，正文正常收尾。
  - Spark 关闭思考：77 token 正常；自动+中预算在 96 总 token 上限下按 68 思考预算收尾，正文正常出现。
- 新增 `test/thinking-profile.test.js`，覆盖模板识别、自动推荐、关闭、max=-1、始终思考、`maxTokens` 钳制和极小上限直接关思考；`npm test` 29 组全部通过。
- 该版本默认主模型按实测改为 Qwen3.5-4B Q8；MiMo/Spark 仍可在模型库手动选择。

## 0.2.9 更新（本地重排独立服务 + 模型库角色映射修复）

- `LlamaService` 新增 `rerank` 形态：真实带 `--reranking --pooling rank` 启动分类头模型，不再把重排当成普通生成模型。
- 新增 `rerankModel / rerankCtx / rerankPort / rerankLoadTimeoutSec / rerankTimeoutSec / rerankAutoStart` 设置；端口 0 由系统分配，上下文 0 按模型推导。
- 联网检索或显式深度研究时按需启动本地重排，第一次检索自动加载；外部 `rerankUrl` 优先，失败自动回退规则打分。
- 「专用模型」页新增“检索重排”槽位、自动启动开关、启动并自检按钮；真实调用 `/rerank` 显示相关性分数。
- 修复模型库“填入设置”把重排写进 `embeddingModel`、把视觉写进 `chatModel` 的角色错位；现在按 main/vision/asr/rerank/embed 分别写入对应字段。
- 修复 Windows 路径反斜杠与设置里正斜杠不一致导致下拉框显示空白：模型下拉按归一化路径匹配，主模型/视觉/语音/重排都能正确回显。
- 重排块新增“停止重排”，可释放 0.6B 模型内存；嵌入/重排的加载状态不再覆盖主对话模型状态栏。
- 当前设置已接入本机 `Qwen3-Reranker-0.6B-causal.Q8_0.gguf`；真实测试返回相关文档 0.9989、无关文档 0.000116。

## 0.2.8 更新（动态后端/上下文/媒体数量，去掉非必须硬编码）

- 启动前真实询问 `llama-server --list-devices`：纯 CPU 运行时把 `gpuLayers=-1` 自动归零，不再假装“全部 offload”；模型评估页显示“运行时无 GPU 后端（CPU 模式）”。
- 上下文统一为“用户值 > 0 原样使用，0=按模型体量和内存自动推荐”，`agent`、`deep_research`、`research-profile`、主模型启动四处使用同一口径，删除 32768/16384 两套不一致回退。
- 自动媒体流水线改为读取 `imageMaxCount`：用户设 8 张时不再被固定 4 张截断；仍尊重用户设置的上限。
- 模型扫描目录改为 `modelDirs + AICODER_MODEL_DIRS + 标准目录`，移除 `C:\Program Files\AI Workflow Studio\models` 和 `D:\models` 两个固定绝对路径。
- 嵌入服务改用系统分配的空闲端口，不再固定 `chat port + 1` 与辅助模型 18081 抢占。
- 新增运行测试：`effectiveCtx` 用户值优先、`effectiveGpuLayers` 正数/0 原样、后端探测返回布尔、六张图不被 4 张截断。

## 0.2.7 更新（中文信息图排版开关进入设置）

- 设置「执行、媒体与构建」新增“中文信息图优先本地排版”开关，默认开启；关闭后才会让在线图像模型处理信息图。
- 设置读写、默认值、文档三处同步，避免只有代码默认值、UI 无法调整。
- 新增单测断言默认开关为 true。

## 0.2.6 更新（两分钟旁白不再被截断 + 本地信息图不等在线通道）

- `video_compose` 去掉会让视频被短旁白截断的 `-shortest`；旁白不足时补静音，视频严格按请求的画面总时长收尾。
- 两分钟中文旁白现在真实生成约 1 分 56 秒，视频实测 2 分 00 秒，不再是二十秒。
- 两张中文信息图都走本地文字排版，含真实路线、预算、贴士；本地图连续生成不再等待在线免费通道的 50 秒间隔。
- 纯媒体任务完成后的会话文本会列出真实文件位置，不再只说“已生成”。

## 0.2.4 更新（中文信息图本地排版 + 视频素材格式硬校验）

- 纯媒体任务首页直通，不再让 4B 模型先“规划”再编造图片名；直接按中文数量生图、按中文时长合成视频。
- 中文“信息图/图表”改用内置 ffmpeg + 微软雅黑真实排版，输出 PNG，标题、要点、页脚都清晰可读；不再依赖在线模型画出一张无关照片。
- 视频工具只接受 PNG/JPG/WEBP；遇到 SVG 直接报格式不支持，避免 ffmpeg 报 `Decoder (codec svg) not found`。
- 媒体补齐只认真实 png/jpg/webp/mp4 文件，失败过的工具名不算完成。
- 新增 `image-info-card` 单测，真实生成 1024×768 中文信息图并检查文件大小。

## 0.2.0 更新（多模态长任务确定性补齐）

- 真实压力测试暴露：纯中文长任务要求“调研 + 两张信息图 + 两分钟旁白视频”，4B 模型只输出文字报告和字符画，没有调用图片/视频工具。
- 修复方式不是改提示词碰运气，而是在主智能体收尾前做确定性检查：用户明确要求图片/信息图/海报/视频，而本轮没有真正调用对应工具时，自动执行 `image_generate` / `video_generate`，把真实文件路径追加到回答。
- 自动补齐支持“两张/三张/四张”等中文数量、两分钟等中文时长；免费在线图像通道每网络 45 秒限一张，第二张前会自动等待窗口。
- 工具提示词同步加硬约束：不能用表格、字符画、设计说明或“已生成”冒充媒体产物；多步骤任务必须逐项继续，不能做一半就停在方案。
- 新增 `media-intent` 单元测试：识别信息图、视频、中文数量、两分钟时长，并排除图片编辑、视频转写。

## 0.1.99 更新（MCP 路径空格修复 + 40 工具全量回归）

- 修复 Windows 上 MCP 服务器命令含空格时启动失败：`shell:true` 会把 `C:\Users\...\Doubao\User` 截断成 `C:\Users\Administrator\AppData\Local\Doubao\User` 并报“不是内部或外部命令”。现在绝对 `.exe` 直接 `CreateProcess`，只有 `.cmd/.bat` 或 PATH 裸命令才走 shell。
- 新增 `tools:regression:extended`：13 个本地/沙盒工具真实执行，覆盖项目地图、沙盒体检、TTS、离线转写、媒体探测、图片编辑、视频合成/裁剪、下载、代码执行、项目测试、长任务台账。
- 新增 `tools:regression:generative`：在线文生图、分镜视频、音乐服务契约、翻译、代码子智能体真实模型链；会临时启动本地 llama.cpp，跑完停止。
- 新增 `tools:regression:all`：三批依次执行，对应 40 个内置工具的全量回归。
- 本轮真实回归：基线 27/27、扩展 18/18、生成/模型 10/10、APK 构建 1/1、深度研究前台 1/1；40 个工具全部有当日实机证据。

## 0.1.98 更新（GitHub 一手正文进入研究证据）

- 前台研究暴露出真实问题：问“llama.cpp 在 Windows 上编译需要哪些工具”，6 条来源全是仓库标题/简介，模型只能回答“证据不足”。
- 根因：`github.com` 被当成反爬站点直接跳过，只保留搜索结果里的仓库简介，README/构建文档从未进入证据。
- 修复：GitHub 来源改走 API `repos/{owner}/{repo}/readme`（有 `githubToken` 时自动带鉴权），`/blob/` 链接走 `contents/{path}`；失败才退回搜索摘要，不再无条件跳过。README 原文进入 `text`，并按 `researchPageChars` 截取。
- 修复 GitHub 仓库搜索长查询 0 条：不再先搜整句（会被大量“简介里提一句”的周边工具挤掉），改为先按项目名 `in:name` 精确搜，`llama.cpp MSVC` 稳定命中 `ggml-org/llama.cpp`，主仓库 README 排第一。
- GitHub 证据不再只截 README 开头：自动顺着 README 里的 `docs/build.md` 等构建/安装链接抓正文，并把 Windows/MSVC/CMake 相关行提取成“关键摘录”放在前 1200 字，避免回答模型因截断看不到编译工具。
- 主仓库按 `in:name` 精确结果加权重排，`llama.cpp MSVC` 的证据第 1 条固定为 `ggml-org/llama.cpp`，不再被只在简介里提一句的周边工具挤到后面。
- 修复“完成”后仍只看到轨迹的问题：深研结束时以已落盘会话正文回填正文块并滚到结论开头；`####` 小标题也正常渲染，不再显示成原始井号。
- 修复辅助规划模型把技术名拼错导致整条研究跑偏：`llama.cpp` 被写成 `llamma.cpp` 时按用户原词做 1 字符纠错，子问题、检索词和证据标题统一回到正确拼写。
- 长研究完成后不再停在工具轨迹：正文块单独滚动到开头，打开历史会话同样直接显示结论；用户主动用滚轮/触摸翻页时不强行拉回。
- GitHub API 未配令牌时每小时只有 60 次，深度研究连续抓 README/构建文档会触发 403；设置 → 联网检索里的 GitHub Token 会同时用于搜索和正文抓取，建议开启 GitHub-only 研究前先填。

## 0.1.93 更新（打开历史会话也先看到结论）

- 0.1.92 修了“新回答完成时贴底”，但重新打开历史长会话仍在底部，用户看到的还是 planner/reader 轨迹。
- 0.1.93 统一规则：历史会话最后一条是长回答时，打开后滚到该回答开头；短会话仍贴底。
- 同一规则用于 0.1.92 的完成事件，两条路径都由真实 0.1.91 前台研究截图暴露。

## 0.1.92 更新（研究长回答完成后自动回到结论开头）

- 前台实测暴露：深度研究耗时 464 秒，结论写在正文，但完成后页面停在底部，只看到 planner/reader/critic 轨迹和来源，看起来像“没有回答”。
- 修复：`done` 时若回答块高于消息区一半，自动把回答开头滚进视野；短回答仍贴底；用户手动上翻时（`followStream=false` 且不在底部）不强制拉回。
- 该次前台研究真实产出：3 个子问题、每个 6 条来源、`critic` 1 轮、报告文件 `research\20261216092548-...md`，引用校验通过；结论因证据不足主动说明无法完成，不是伪造答案。

## 0.1.91 更新（真实重排、真实 SearXNG、第三方 MCP 客户端与模型直链）

- MCP 第三方客户端：用官方 `@modelcontextprotocol/client@2.4.0` 写独立 stdio 客户端，真实 `tools/list` → `tools/call deep_research`，耗时 138.9 秒，返回完整研究报告与 JSON；不再只靠仓库内自测脚本。
- 重排服务：本机 `llama-server --rerank --pooling rank` + 带分类头的 `Qwen3-Reranker-0.6B.Q8_0.gguf`，真实请求 `POST /v1/rerank` 返回 `index=0`（正确文档）`relevance_score=0.99987`；应用 `research.collect` 已真实调用该服务，返回条目带 100+ 的重排融合分。
- 关键坑：`mradermacher` 的 Qwen3-Reranker GGUF 丢了分类头，服务能启动但所有分数接近 0、排序错误；0.1.91 默认链接改为 `zhiqian99/...-llama_cpp`（0.6B）与 `ebasking/...-llama_cpp`（8B），并在模型推荐测试里锁死。
- 真实 SearXNG：从源码在 Windows 本机起 `127.0.0.1:8088`，`/search?q=llama.cpp&format=json` 返回 HTTP 200、7 条结果；应用适配器真实拿到 6 条并进入重排，腾讯云/CSDN 抓取失败按既有回退处理。
- 模型链接逐个 HEAD 校验：`huggingface.co` 在本机不可达，相关 ASR/Whisper/LFM3/Fathom 链接统一改为 `hf-mirror.com`；`Qwen/Qwen3-Reranker-0.6B-GGUF` 返回 401，已替换为可用直链；`Embedding-4B`、`Reranker-4B` 补成 `.gguf` 直链。
- 新增回归：模型推荐测试禁止 `huggingface.co`，并断言重排默认必须是带分类头的转换版。
- 全量 `npm test`、`npm run audit` 通过（222 个 JS 文件、40 个工具、196 个设置项）。

## 0.1.90 更新（A3 验收兜底：task 名写错不再反复失败）

- 0.1.89 前台长任务真实跑通：模型自己建账、读文件、改 `src/math.js`、写 5 个检查点，A1/A2 自动 verified；A3 因模型把 `task` 写成未识别的 `run` 连续失败，人工引导改成 `custom` 后才通过，最终 3/3 verified、`close` 成功。
- 修复：`task_ledger verify` 在 `task` 不是 test/build/lint/typecheck/install 时，自动回退到该验收项建账时绑定的真实命令，并按 `custom` 执行；显式 test/build 仍保留绑定命令校验，不能用 test 冒充 build。
- 新增回归：`test/task-ledger.test.js` 用 `node -e` 验收项 + `task: run` 断言必须真实执行绑定命令并 verified。
- 真实长任务产物：`add=5 / sub=3 / div=3 / mul=12`，台账 6 个检查点、8 条哈希链事件；全量测试、审计通过；版本号 0.1.89 → 0.1.90。

## 0.1.89 更新（台账建账兼容：acceptance 写成文字也能拆成验收项）

- 前台长任务继续暴露问题：4B 模型把 `acceptance` 写成一段文字，而不是字符串数组，`task_ledger start` 判为“没有验收项”，连续重试 3 次仍失败。
- 现在 `task_ledger start` 会把单段文字按换行、分号、`A1/A2/A3` 前缀拆成独立验收项，并去掉前缀；单对象也会包成数组。成功时在输出里明确提示“已拆成 N 条，建议直接传字符串数组”。
- `test/task-ledger.test.js` 新增一段文字验收项的回归：必须拆成 2 条且可继续 checkpoint/verify，不能整段吞掉。
- 全量测试、审计通过；版本号 0.1.88 → 0.1.89。

## 0.1.88 更新（长任务提前收尾修复：不再误判“不要编造”）

- 继续修复前台长任务：`directToolResult` 原来把“不要编造/不要猜”也当成“只返回工具原始输出”，模型刚调用一次 `task_ledger start` 就被强制收尾，连 start 参数错误都没机会修正。
- 现在只认明确的“只要工具结果 / 只给输出 / 把原文贴出来 / 直接返回工具输出”；“不要编造命令结果”等质量要求不再触发提前收尾。
- 新增导出 `wantsRawToolResult` 并在 `test/agent-tool-loop.test.js` 中锁定正反例：正常长任务返回 false，明确要原始输出返回 true。
- 全量测试、审计通过；版本号 0.1.87 → 0.1.88。

## 0.1.87 更新（工具循环修复：正文导语不再提前终止长任务）

- 修复前台真实长任务暴露的问题：模型在原生 `tool_calls` 前附带“我先看一下目录”这类正文导语时，智能体把导语当成最终答案并直接结束，导致长任务只执行第一次 `task_ledger start` 就停在 0/3 验收。
- 现在原生工具调用执行完会清空导语并继续下一轮；只有用户明确要求“只给工具结果”时才直接返回工具输出，达到步数上限或预取冲突时仍正常收尾。
- 新增 `test/agent-tool-loop.test.js`：用本地 SSE 桩返回“正文 + 原生 tool_calls”，断言必须发生第二次模型请求、真实执行 `list_dir`，且最终答案来自工具执行之后。
- 全量测试、审计通过；版本号 0.1.86 → 0.1.87。

## 0.1.86 更新（工具回归与依赖审计修复）

- 新增 `scripts/tool-regression-live.js`（`npm run tools:regression`）：在独立工作区和临时知识库中真实调用 20 个过去没有直接用例的工具，共 27 项断言，覆盖音频转换/裁剪/合并、二进制解析、代码大纲、依赖审计、文档抽取、精确编辑、事务多文件编辑、文件信息/glob/grep、HTTP 请求与安全头、知识库增删查、MCP 发现/调用、音乐分析、安全审计。
- 修复 `dependency_audit` 只读 lock、没有 `package-lock.json` 时把依赖报成 0 个的问题；现在无 lock 时按 `package.json` 声明版本查询，并去掉 `^`/`~` 前缀，跳过 git/workspace 等不可查询依赖。
- OSV 在部分网络不可达时，`dependency_audit` 自动回退 npm 官方安全公告库；实测 lodash 4.17.20 命中 4 条 GHSA 漏洞，不再只给一句“未发现”。
- 新增 `test/dependency-audit.test.js`，锁定无 lock 依赖收集、版本前缀清理与 dev 标记；工具回归证据写入 `tmp/tool-regression-0185/evidence.json`。
- 全量测试、审计通过；版本号 0.1.85 → 0.1.86。

## 0.1.85 更新（研究链 P2：SearXNG 优先源、可选 reranker、来源关系、MCP Server）

- 新增可选的 SearXNG 优先源：设置里勾选并填实例地址后，本轮优先走 `/<search?format=json>`，同轮不再重复打 Bing/360/DDG；实例返回空结果或报错时自动回退 Bing + DuckDuckGo，并在检索台账里记录回退原因。
- 新增可选的本地 reranker：填 `rerankUrl`（如自建 `/rerank` 服务）后，候选来源按 `relevance_score` 重排；超时、非 JSON 或解析失败都保持规则打分，不影响研究主流程。
- 来源关系：每条证据记录它支撑的子问题，报告新增“来源关系”表（编号 → 子问题），JSON 报告的 `sources[].sub` 同步带出。
- 新增 stdio MCP Server `scripts/mcp-server.js`（`npm run mcp`）：向外部 Agent 暴露 `deep_research` 工具，参数含 question/depth/max_sources/critic_rounds/kb_results，复用桌面版的检索链、报告落盘与设置；模型地址默认 `http://127.0.0.1:<modelPort>`，可用 `AICODER_MODEL_BASE` 覆盖。
- 设置页新增 SearXNG 地址、Reranker 地址；全量设置默认字段 194 → 196。
- 新增 `test/search-adapters.test.js`（假 SearXNG/reranker 服务，验证优先源与重排真实生效）与 `test/mcp-server.test.js`（initialize/tools.list/tools.call 契约）。
- 前台跑真实研究时修掉两个新暴露的问题：批判复核返回对象式矛盾时报告曾显示 `[object Object]`，现在统一转成“断言：说明”的可读文本并加回归测试；MCP 直跑没有 Electron `app`，模型日志目录改为回退 `APPDATA`，搜索辅助模型不再报 `getPath` 不可用。
- 全量测试、审计通过；版本号 0.1.84 → 0.1.85。

## 0.1.84 更新（研究链 P1：本地知识库证据、报告落盘、批判复核）

- 深度研究开始接入本地知识库：命中片段作为 `[L1]..` 本地证据，与网页 `[n]` 一起进入汇总和引用校验；默认只在本机推理时启用，远程模型不发送本地资料（可在设置里显式打开）。
- 引用校验支持本地编号：`[L1]` 参与合法性检查，越界的 `[L2]`、没有正文的 `[Ln]` 会被判失败；版本号/日期护栏也会在本地证据里核对。
- 研究结束自动落盘 `数据目录/research/<时间戳>-<问题>.md` 和 `.json`：含目标、范围、非目标、子问题、网页来源表、本地证据表、结论、引用校验、批判复核、完整轨迹和耗时。
- 新增批判性复核：默认 1 轮，只输出“无证据断言 / 证据矛盾 / 缺失视角”，不重写答案；轮数可配，0 关闭。
- 设置页新增：研究批判复核轮数、本地知识库证据条数（0=按子问题数动态推导）、本地知识库是否可用于远程模型。
- 新增 `test/research-report.test.js`：覆盖 `[L1]` 合法/越界、本地证据清单、critic 解析、Markdown/JSON 落盘。
- 全量测试、审计通过；版本号 0.1.83 → 0.1.84。

## 0.1.83 更新（来源清单彻底去农场与引用校验误报修复）

- 0.1.82 前台实测仍有 CSDN 结果混进来源清单：实体过滤只剔除“不含实体”的条目，内容农场只要标题里带 OpenAlex 就能通过。
- 0.1.83 在打分排序后新增农场剔除：CSDN、聚合站、问答站、图片站等命中 `isContentFarm` 的结果，只要还有至少 4 条正规来源就直接不进证据清单；用户明确要搜某站点（如“CSDN 上的文章”）时才保留。
- 修复引用校验误报：回答里的 Markdown 章节编号（`#### 2.1 基础查询能力`）曾被版本号护栏识别成“版本 2.1”，导致整篇回答被判“证据未包含”、白跑两轮引用修复。现在先剥掉标题行，且只认带 `v`/`版本` 前缀或三段以上数字的真实版本号。
- “有资料没有抓到正文”现在只针对被引用的资料；没被引用的空条目不再否决整篇回答。
- 真实复测：`collect` 返回 8 条，`docs.openalex.org` 仍为第 1，CSDN/飞书/10100/aiproducthub 均不出现；标题编号不再触发版本护栏。
- 全量测试、审计通过；版本号 0.1.82 → 0.1.83。

## 0.1.82 更新（学术意图误触发与无实体结果清理）

- 0.1.81 前台实测暴露：查 OpenAlex API 数据类型的子问题，`expected_evidence` 里写了“如作者、论文、书籍等”，结果仍被判定为学术意图，混入了 arXiv/PubMed 论文。
- 学术源判断现在只看子问题的 `question` 和 `search_query`，不再看“需要什么证据”的描述文本；描述里出现“论文”不再自动开学术源。
- 文档/API 类问题新增实体过滤：标题、URL、摘要都不含问题实体的结果直接剔除，实测查 OpenAlex 时飞书开放平台、无关 CSDN 结果不再进入来源列表。
- 0.1.81 前台实测：官方文档 `docs.openalex.org` 已排 `[1]`，正文正确引用并主动指出飞书结果无关；0.1.82 进一步清掉这类无关条目。
- 全量测试、审计通过；版本号 0.1.81 → 0.1.82。

## 0.1.81 更新（官方文档识别与内容农场降权）

- 修复 0.1.80 实测暴露的误判：`https://aiproducthub.cn/docs` 因为标题里有“官方文档”、路径是 `/docs`，被 `official-docs` 探测器当成 OpenAlex 官方站，排到了 `[1]`。
- 官方文档探测现在要求根域主标签与问题实体同名或包含实体（`openalex.org`、`docs.openalex.org` 通过，`aiproducthub.cn` 不通过），第三方站不能再靠标题/子域名冒充官方站。
- 新增实体命中检查：标题、URL、摘要都不含问题实体的结果扣分；内容农场（AIProductHub、moriapi、dwo、10100、CSDN 等）在文档/API 类查询中额外降权。
- 文档/API 意图下的真实官方文档获得额外权威加权，实测 `OpenAlex API 官方文档` 查询中 `docs.openalex.org` 从第 2 升到第 1，score 111.9，第三方介绍 73.7、内容农场 36.2。
- 全量测试、审计通过；版本号 0.1.80 → 0.1.81。

## 0.1.80 更新（学术源按问题意图过滤）

- 修复文档/API 类深度研究被论文源凑数的问题：以前 `deep_research` 对每个子问题都传 `academic: true`，查“OpenAlex API 官方文档”也会混进 arXiv/OpenAlex 论文。
- 现在只有子问题本身在找论文、文献、综述、预印本、引用分析或 benchmark 时才打开学术源；查文档、API、产品、版本记录时只走网页源和官方文档探测。
- 学术实体名（OpenAlex / arXiv / Semantic Scholar）不再单独触发学术源，避免“提到实体”就被当成“要找论文”。
- 执行轨迹新增“学术源：按子问题意图过滤”，方便在界面上核对本轮到底开没开学术源。
- 新增回归断言：文档类问题不得打开学术源；明确找论文/文献时才打开；深度研究传给 reader 的 `academic` 必须为 false。
- 全量测试、审计通过；版本号 0.1.79 → 0.1.80。

## 0.1.79 更新（搜索质量与官方文档优先）

- 修复 Bing 搜索：旧的 `cc=cn + setlang=zh-Hans` 参数会让英文技术查询返回 0 条或本地导航站；改为 `setlang=en + cc=us`，并修正 HTML 回退地址（以前回退仍请求 RSS 地址）。
- 新增官方文档探测器：查询里出现 API/文档/官方/手册等意图时，从搜索结果识别官方根域，探测 `docs.<根域>` 与 `<根域>/docs`，命中后作为 `official-docs` 高权威来源加入候选。
- 实测：`OpenAlex API official documentation` 通过 Bing 能返回 `help.openalex.org/api/`、`help.openalex.org/quickstart/`；探测器额外命中 `docs.openalex.org`。
- 新增回归断言：Bing URL 必须带 `setlang=en` 和 `cc=us`，不得回退到中文市场参数。
- 版本号 0.1.78 → 0.1.79。

## 0.1.78 更新（深度研究路由与来源落库修复）

- “深度研究 / deep_research”现在在网页预取之前判定，直接进入多子问题研究链，不再先抓一堆泛化网页把 `researchDone` 置真、把真正的深度研究跳过。
- `deep_research` 返回值新增真实 `sources` 清单（标题、URL、来源、分数）和 `ledger`，主进程会把来源传给 UI、参与引用核验并追加研究台账。
- 智能体内部调用带 `sources` 的工具时也会收集来源并回传；以前只返回正文，来源列表为空。
- 新增断言：研究结果必须返回与 `[n]` 对齐的来源清单。
- 版本号 0.1.77 → 0.1.78。
- 操作说明见 [`docs/DEEP-RESEARCH.md`](docs/DEEP-RESEARCH.md)：区分「联网按钮」和「深度研究」，含档位、0=自动、来源校验和排查步骤。

## 0.1.77 更新（设置页保存入口修复）

- 设置页改在左侧导航底部固定“保存设置”入口，任何分类修改后都能直接保存，不再必须先切到「推理参数」页。
- 设置项发生改动时显示“有改动，点「保存设置」生效”，保存成功后显示时间戳；保存流程仍会重启本地 API、按需重载嵌入模型。
- 版本号 0.1.76 → 0.1.77。

## 0.1.76 更新（研究链并行 + 缺口补搜 + 学术源）

- `deep_research` 的 reader 从串行改为并行：并发数由 `researchPreset` 和机器/模型能力动态推导，也可用 `deepResearchConcurrency` 覆盖；不设隐藏上限。
- 新增缺口分析轮：对照每个子问题的 `expected_evidence` 生成补搜问题，再真实检索；`deepResearchGapRounds` 可设 `-1=按档位`、`0=关闭`、任意正数。
- 每轮补搜问题数由 `deepResearchGapQueries` 控制，同样支持自动推导和用户覆盖。
- 新增学术检索源：arXiv Atom API、OpenAlex、PubMed E-utilities；Semantic Scholar 作为可选源，支持单独填 API Key，未填时可能 429。
- 学术源只用于研究链和明确学术查询，不污染普通 `search_web`；来源仍保留真实 URL、编号和引用校验。
- 新增研究档位：`auto / fast / deep / ultra`；默认 `auto`，远程模型、24GB+ VRAM 或 64GB+ RAM 自动推荐 `ultra`，不会被本机低配截断。
- 设置页新增研究档位、并发、缺口轮数、每轮补搜数、研究总预算、学术源开关和 Semantic Scholar Key。
- 新增并行/缺口/学术解析/动态预算测试；全量测试、审计通过；版本号 0.1.75 → 0.1.76。

## 0.1.75 更新（图片任务工具路由修复）

- 修复“只转写截图中文字”被主模型误判成语音任务、去调用 `audio_transcribe` 并伪造不存在文件路径的问题。
- 工具路由现在识别「[图片内容]」上下文：纯图片轮不再向模型暴露 ASR/TTS/音频编辑工具，优先项也不会补回这些工具。
- 系统提示明确：图片已由视觉模型识别，直接依据 `[图片内容]` 回答，禁止重复识别或编造没有的文字。
- 新增图片专用路由断言；全量测试、审计通过；版本号 0.1.74 → 0.1.75。

## 0.1.74 更新（多模态解码稳定性修复）

- 修复 Qwen2.5-VL 在 CPU 上以 `temperature=0` 贪心解码时可能整段重复同一个词（0.1.73 实测截图的 OCR 结果变成 20 行“浏览器”）的问题。
- 多模态请求改为可配置采样：视觉 `temperature=0.2 / repeat_penalty=1.08`，语音转写 `0.1 / 1.05`，音乐理解 `0.3 / 1.05`；文本工具调用和翻译仍保持确定性输出。
- 同一张截图直连视觉服务复测，原文 OCR 正常输出桌面名称、窗口标签和侧栏项；修复后走应用主链路再次复测通过。
- 全量测试、审计通过；版本号 0.1.73 → 0.1.74。

## 0.1.73 更新（专用模型真实配置与输出上限解耦）

- 视觉/语音/翻译/音乐四个专用槽位新增「最大输出 tokens」：`0=推荐`、`-1=不限`、正数按用户值；不再把 700/900 写死成不可调上限。
- 视觉与音频请求超时默认从 180 秒提高到 600 秒，避免 CPU 上大图预填充 + 生成本身就超过 3 分钟时被误判为“没收到图片”。
- 专用模型推荐卡改为区分「建议」与「已配置」：已配置时直接显示当前真实槽位、模型和 mmproj，不再出现“设置里选了 VL，卡片却写 LFM3”的误导。
- 本机 16GB / i5-11400F 实测配置：视觉 `Qwen2.5-VL-3B-Instruct-Q4_K_M + Q8 mmproj`、语音/音乐 `Qwen2.5-Omni-3B-Q4_K_M + omni mmproj`、翻译 `Qwen3.5-4B-Q8`；四槽位自检全部真实加载并推理通过。
- 全量测试、审计通过；版本号 0.1.72 → 0.1.73。

## 0.1.72 更新（专用模型自检 + 状态与线程修正）

- 「设置 → 专用模型」新增「自检专用模型」：按已保存设置逐个真实加载、发一条最小推理、显示实际端口/耗时/回复，测完自动卸载，避免占内存；未配置的角色明确显示“复用”而不是假失败。
- 修复嵌入模型状态覆盖主模型状态栏的问题：顶部模型胶囊、端口和 ctx 只反映对话主模型，不再出现“嵌入模型已加载”把主模型状态顶掉。
- CPU 线程不再只有“物理核+2”一档：`0=智能`、`-1=全部逻辑核`、正数按用户值；超过逻辑核会明确报错，不会静默截断。
- 专用模型槽位仍保持独立端口；端口被占用时由 llama.cpp 服务动态寻找下一个空闲端口，自检结果会显示实际端口，便于核对。
- 全量测试、审计通过；新增线程策略与专用自检跳过路径断言。

## 0.1.71 更新（专用子模型 + MCP 融合）

- 视觉读取、语音转写、翻译、音乐理解各有独立模型/ mmproj / 上下文 / 端口 / 超时；上下文填 0 时按模型原生上下文与可用内存推导，不写死 8K/16K。
- 视觉、语音、音乐留空自动复用辅助多模态模型；要独立常驻也可在「设置 → 专用模型」单独选，互不抢占主模型上下文。
- 语音合成新增 OpenAI 兼容 TTS API（模型/音色/格式/超时全部可调），未配置时回退 Windows 离线语音；`tts:speak` 已改为同一条真实链路。
- 图片生成新增独立引擎选择（本地 SD WebUI / Pollinations / 自动），与视觉读取完全分开。
- 新增 `translate_text`、`music_analyze`、`music_generate`：翻译优先用专用翻译模型，否则回退主模型；音乐理解可独立选模型；音乐生成接 MusicGen / ACE-Step / 自建 HTTP 服务，未配置时明确报错，不伪造音频。
- 新增 MCP stdio 客户端：`mcp_list` / `mcp_call` 可用，并且启动/保存设置后会真实发现工具、动态注入工具 schema，模型可直接调用 `mcp_<server>_<tool>`；配置为空不起进程。
- 三条路线融合状态：Golden-Agent 的工具语法/早停/分页已主链路化；Harombe 的环境隔离、网络拦截、密钥清洗、改动追踪已在沙盒；MCP 从“只有概念”补成可配置、可发现、可调用、可注入的动态工具层。
- 新增 `test/special-model.test.js`（真实本地 HTTP 验证 TTS、音乐生成、翻译写文件）和 `test/mcp.test.js`（真实 stdio MCP 服务器 + 动态注入/清理）。
- 版本号继续递增：0.1.70 → 0.1.71。

## 0.1.66 更新（工作区外写入审批）

- `write_file` 目标在工作区外时不再直接报“路径越界”，而是弹窗询问：仅此次 / 本会话 / 拒绝。
- 选择“本会话”后，同一路径后续写入不再重复弹窗；选择“拒绝”则明确返回未写入。
- 工作区内写入保持原来的直接写入，不增加确认步骤。
- 新增 `test/outside-write.test.js`，真实覆盖 once / deny / session / inside 四种路径。
- 版本号继续递增：0.1.65 → 0.1.66。

## 0.1.65 更新（历史会话自动修复）

- 打开旧会话时自动合并同一工具调用的“执行中 + 完成”两条记录，只保留一条带真实结果的芯片。
- 旧助手正文为空、但工具已有成功结果时，用真实工具输出回填正文，不再出现“只有一个芯片、正文空白”。
- 载入会话时保留 `tools` 台账，后续保存不会把工具记录丢掉。
- 版本号继续递增：0.1.64 → 0.1.65。

## 0.1.64 更新（工具结果直达 + 可点开真实输出）

- 用户明确“只要工具结果 / 把原文贴出来 / 直接返回输出”时，工具成功后直接把真实输出作为答案，不再让 4B 小模型多跑一轮可能空转或编造的生成。
- 工具调用事件增加 `id`，同一调用只保留一个芯片；`done` 事件带完整工具台账，晚到的结果事件不会再丢。
- 工具芯片可点击展开“参数 + 真实输出”，执行了什么、返回了什么都能当场核对。
- 修复 0.1.63 前台“芯片显示完成但正文为空”的事件顺序问题；实测 `read_file offset=5` 返回 4 行并给出 `offset=9` 页脚。
- 默认在允许代码执行时开启“改文件”，避免工具实际没开却被误判为功能坏了。
- 清理 C 盘 29GB 旧便携解包临时目录（C 盘剩余从 0.3GB 恢复到约 22GB），便携版无法解包启动的根因一并解决。
- 全量测试、审计通过；EXE 与仓库同步。版本号继续递增：0.1.63 → 0.1.64。

## 0.1.63 更新（工具结果兜底与分页前台验证）

- 新增“只要工具结果”直达路径，工具成功即返回真实输出，不再等待第二轮模型生成。
- 工具芯片按调用 id 去重，结果事件晚到时只更新原芯片；工具结果写入会话台账。
- 前台用 Qwen3.5-4B 真实调用 `read_file big.txt offset=5`，返回 `line-5` 至 `line-8` 与 `[已显示第 5-8 行，共 31 行；继续读请传 offset=9]`。
- 全量测试、审计通过；EXE 与仓库同步。

## 0.1.62 更新（历史会话统一走显示清洗）

- `addMessage` 对助手正文统一走 `cleanForDisplay`，历史会话里的 `<tool_code>`、`<tool_call>`、LFM2 工具块在重新打开时也不会再露出来。
- 全量测试、审计通过；EXE 与仓库同步。
- 版本号继续递增：0.1.61 → 0.1.62。

## 0.1.61 更新（旧会话里的工具残片不再显示）

- 前端 `cleanForDisplay` 同步清理 `<tool_code>…</tool_code>`、LFM2 工具块；0.1.59 及更早保存的会话重新打开时不再显示空 `<tool_code>`。
- 仅前端渲染修复，工具执行与分页逻辑不变；全量测试与审计通过。
- 版本号继续递增：0.1.60 → 0.1.61。

## 0.1.60 更新（工具块闭合即收流 + 空结果可读）

- 文本形式的工具块一旦闭合就立即取消流读取，不再等模型把剩余上下文预算吐完；实测工具调用从“两分钟空白”降到工具块闭合即执行。
- `read_file` 读到空行不再返回空字符串：页脚改为「第 N 行为空行；文件共 M 行」，前端不会只显示一个空 `<tool_code>`。
- 最终答案与流式显示同步清理 `<tool_code>…</tool_code>` 残留。
- 新增 SSE 回归：工具块闭合后 2 秒内必须收流；全量测试通过。
- 版本号继续递增：0.1.59 → 0.1.60。

## 0.1.59 更新（吸收 Golden-Agent / Harombe 的工具链路，前台不再闪工具块）

- 新增多格式工具调用解析：除原生 `tool_calls` 外，同时支持 Qwen3/Qwen3.5 的 `<function=...><parameter=...>`、LFM2 的 `<|tool_call_start|>[tool(...)]<|tool_call_end|>`、以及漏特殊 token 的裸 `[tool(...)]`；裸调用只接受已注册工具名，避免把正文里的 `[Note(...)]` 当工具。
- 流式输出增加工具块过滤：`<tool_call>…`、`<|tool_call_start|>…` 以及半截标记不会先闪到前台；工具执行完才由 `rmToolBlock` 收尾。
- `read_file` 支持 `offset` 分页，页脚给出下一次 `offset`，不再一次性把整文件塞进上下文；新增「单页读取字符」设置，`0` 表示整文件，不写死上限。
- `智能体步数`、`工具失败收尾阈值` 支持 `0 = 不限`；设置页、加载、保存三处不再用 `|| 8 / || 2` 吞掉 0。
- `cleanPlaceholder` 同步清理 LFM2 工具块，最终答案不会残留标签。
- 新增 `test/tool-parse.test.js`：覆盖 Qwen3 XML、LFM2、裸 Pythonic、未知工具拒绝、流式隐藏、真实 `execTool` 分页；全量 16 个测试套件通过。
- 版本号继续递增：0.1.58 → 0.1.59。

## 0.1.58 更新（显式 Repo Map 预算不再被小模型忽略）

- 小模型经常省略可选的 `budget_chars` 参数。现在 `project_index` 会在参数缺失时，从用户原话里的 `budget_chars=3000` 这类显式写法读取预算，不再静默使用自动预算。
- 返回值新增 `budget` 字段，测试可直接断言 600/3000 是否生效。
- `test/repomap.test.js` 覆盖该回退路径；全量 15 个测试套件通过。
- 版本号继续递增：0.1.57 → 0.1.58。

## 0.1.57 更新（Repo Map：符号图 + 引用频率 + 导入边）

- 新增 `core/repomap.js`：轻量静态符号图，不依赖 tree-sitter；扫描顶层函数/类/类型/路由，统计全局引用频率，解析相对 `require` / `import` 形成导入边。
- `project_index` 升级为 Repo Map：按查询相关度、引用频率、导入入度、入口/测试权重排序；支持 `focus` 与 `budget_chars`，并自动跳过 `assets/vendor/dist` 和压缩产物。
- 输出预算默认按 `ctx × 1.2` 动态推导，可在「设置 → 工具」里用「Repo Map 预算（字）」覆盖；`0` 表示自动，不写死上限。
- 新增 `test/repomap.test.js`：验证相对导入边、查询排序、预算生效、vendor 排除；全量 15 个测试套件通过。
- 版本号继续递增：0.1.56 → 0.1.57。

## 0.1.56 更新（APK 构建不再依赖 PATH，实测出包）

- `core/winproc.js` 新增 `powershellExe()`：从 `System32/WindowsPowerShell/v1.0` 动态解析绝对路径，找不到再回退 `pwsh.exe`。
- `tools/apk_build.js` 的 `build.ps1` 分支改走绝对 PowerShell，受限 PATH 下不再报退出码 -1。
- 实测：`D:\codeagent\build.ps1` 构建成功，产出 `D:\codeagent\build\out\AI-Coder-debug.apk`，29.45 MB，签名信息完整。
- 版本号继续递增：0.1.55 → 0.1.56。

## 0.1.55 更新（Windows 中文输出不再乱码）

- 新增 `core/text.js`：子进程输出先按 UTF-8 解码，检测到替换字符时用 GBK 重解；`npm`/`cmd` 的中文报错不再显示为 `�����ڲ����ⲿ���`。
- `sandbox`、`runner`、`tools/_common` 三处命令执行统一使用该解码器。
- 实测：`cmd /c nosuch_command_xyz` 正确输出「不是内部或外部命令」；打包目录内 `npm test` 仍返回 `foreground-test-ok`。
- 版本号继续按小数点后一位递增：0.1.54 → 0.1.55。

## 0.1.54 更新（随包 Node/npm + 沙盒真实可跑）

- `runtime/node` 随包携带 Node 22 与 npm 10：用户机器没装 Node，也能在沙盒里真实执行 `npm test` / `npm run build`。
- `resources.nodeBinDir()` 动态定位随包 Node（设置 runtimeDir → 环境变量 → 安装包 resources → 随包 runtime），写入沙盒/命令执行的 PATH 最前面，不写死盘符。
- 修复设置页沙盒开关与文档分类不一致的问题：统一提示「设置 → 执行与媒体 → 允许沙盒执行项目与代码」。
- 实测：剥离 PATH 后 `npm --version`、`npm test` 在沙盒内成功；`foreground-test-ok`，退出码 0。
- 用户截图中的 `spawn taskkill ENOENT` 主进程崩溃与 `spawn cmd.exe ENOENT` 已在前一版修复，本版继续保留回归。

## 0.1.53 更新（Windows 进程回收不再依赖 PATH）

- 新增 `core/winproc.js`：通过 `SystemRoot/System32` 解析 `taskkill.exe`、`cmd.exe` 的绝对路径，并在 PATH 缺失时自动补回 System32；所有任务超时/停止模型的进程树回收统一走这里。
- 修复用户截图中的主进程崩溃 `Uncaught Exception: Error: spawn taskkill ENOENT`：不再裸写 `spawn('taskkill')`，所有调用都挂 `.on('error')`，终止失败不会再把 Electron 主进程打崩。
- 修复 `run:command` 在受限环境下的 `spawn cmd.exe ENOENT`：命令执行改用绝对 `cmd.exe`，子进程环境强制包含 `ComSpec` 和 System32。
- 沙盒 `isolatedEnv` 同样强制补齐 Windows 系统环境，避免清理环境变量后连基础命令都无法启动。
- 新增/更新回归：剥离 PATH 中的 System32 后，`sandbox.test.js`、`runner-command.test.js` 仍全部通过；全量测试与审计通过。

## 0.1.52 更新（长任务链路真实验证 + 防假成功）

- 修复 `task_ledger` 失败时只返回 `error` 不返回 `output` 的问题：模型现在能看到“start 缺少 acceptance”“没有活动任务”等真实原因，而不是收到空工具结果后继续瞎猜。
- `start` 兼容小模型误传的 `acceptance_ids`：按当前项目真实可识别的 test/build/lint 命令建立带 `command` 绑定的验收槽位，并明确告警“缺少文字标准”；不再让 3B/4B 模型卡死在同一个参数错误上。
- `verify` 增加验收命令绑定：A2 写着 `npm run build`，就不能用 `npm test` 冒充通过；`node -e` 这类命令只比较前两词，避免长脚本被截断误判。
- `verify` 在 `task=custom` 漏传 `command` 时，从对应验收项文字中回填真实命令，解决模型反复重试同一个空 command 的死循环。
- 新增最终答案守卫 `formatLedgerGuard`：只要本轮使用过 `task_ledger`，但台账没有“全部验收 verified + close 成功”，模型正文里的“任务完成/全部通过”会被替换成真实未闭环状态，并列出 pending 项和最近工具失败。
- 真实长任务验证：4B Qwen3.5、16K 上下文、独立 fixture 工作区，模型自主完成 11 次工具调用（start → 3 次读文件 → 2 次 checkpoint → edit_file → 3 次 verify → close）；台账 3/3 verified、5 个检查点、7 条事件哈希链完整、状态 `done`，构建产物 `dist/result.txt` 为 `add=5 / sub=3 / div=3 / mul=12`。
- 新增 `test/agent-ledger-guard.test.js`，并把命令绑定、custom 回填、失败可读输出加入 `test/task-ledger.test.js`；全量测试与审计通过。

## 0.1.51 更新（长任务持久台账）

- 新增 `task_ledger` 工具和 `core/task-ledger.js`：目标、计划、验收项、检查点、证据写入本地 `tasks/<id>/`，跨轮/跨对话可恢复；不依赖对话上下文记忆。
- 每个事件写入 `events.jsonl` 时带 `seq + prev + hash` 哈希链，状态快照与事件链不一致会报“完整性异常”，并拒绝继续写检查点；被篡改的事件可定位到具体序号。
- `verify` 不再接受模型口头“已完成”：它真实调用 `run_project` 执行 test/build/lint/custom 命令，按退出码把验收项标为 verified/failed，并记录命令、退出码、耗时、输出尾部和输出哈希。
- `close` 只有在全部验收项 verified 后才允许关闭；有 pending/failed 时明确列出未通过项并拒绝关闭。
- 对话 system prompt 注入活动台账摘要（目标、计划、验收、最近检查点、下一步），上下文压缩后仍能读回任务；设置页可开关、调注入字数、改台账目录。
- 设置页新增“查看长任务台账”，通过 IPC `ledger:list` 列出任务、验收进度、检查点数和工作区。
- 新增 `test/task-ledger.test.js`：真实 npm test 验收、提前 close 拒绝、事件链篡改检测、状态快照丢失后按事件重放、关闭后不再注入；全量测试与审计通过。
- 台账工具不进入普通对话的常驻 schema 优先队列，只在长任务/验收/构建/继续类路由中加载；4096 上下文下 40 行输出实测 925 帧，回退 0、高度突跳 0。

## 0.1.50 更新（流式光标不再单独占行）

- 流式光标改为放进最后一个文本块内部，不再作为块元素后的独立行；回答结束时移除光标，正文高度不再突然缩短。
- 结束时若最后一帧正文与最终正文一致，只移除光标，不再整块替换 `innerHTML`；避免 Markdown 重排造成收尾回跳。
- 保留原有兜底：最终帧是“已读取命中页正文”等过程占位时，仍保留屏幕上的真实正文。
- 真机 3B 模型 40 行流式输出采样 861 帧：流式过程中自动跟随 gap 始终为 0，回退次数 0，高度突跳 0，收尾光标已移除。

## 0.1.48 更新（代码任务假成功修复 + 研究事实护栏）

- `code_task` 在 `apply=true` 时不再“审查拦截仍报成功”：reviewer 判定 `needs_fix`、实际写盘 0 个、自动验收缺失或未通过，都会返回 `ok=false`，输出明确标注“未落地”。
- 新增 reviewer 拦截回归用例：验证被拦截时不写盘、`ok=false`、输出包含“未落地”；同时真实 4B 模型重跑成功路径，确认 `mul` 已写盘、`npm test` 通过、返回 `ok=true`。
- 深度研究新增事实型数字护栏：答案中的版本号与完整日期必须能在本轮抓取到的证据正文中找到；找不到就判 `引用校验未通过`，并进入引用修复/删除流程，避免“证据不足却仍给出 v28.0.0 / 2024-06-17”这类凭记忆补数。
- 新增研究护栏回归用例：证据不含版本号/日期时必须失败，修复为“证据不足”后通过。

## 0.1.47 更新（运行上限全部可调 + 流式滚动稳定）

- 下载工具去掉写死的 30 分钟总超时和 512MB 磁盘预留，改为 `downloadTimeoutSec`（0=不限）与 `downloadReserveMb`（0=不预留），并按磁盘余量/设置上限判断。
- 模型下载的连接空闲超时从写死 30 秒改为 `modelDownloadIdleSec`（0=不限）；下载 User-Agent 改为读取项目版本，不再固定 `0.1.34`。
- 本地朗读去掉写死的 2 万字上限，改为 `ttsMaxChars`（0=不限）；朗读执行超时改为 `ttsTimeoutSec`。
- 研究单页正文、抓取字符预算、来源摘录字符分别改为 `researchPageChars`、`researchFetchChars`、`researchSnippetChars`，长文研究不再固定截到 5000 字。
- 模型空答兜底摘要从写死 2000 字改为 `toolFallbackChars`（0=全文）；工具包清单与单文件下载超时改为 `toolPackTimeoutSec`。
- 对话滚动容器关闭浏览器滚动锚定，避免流式输出时正文高度变化把视图拉跳。
- 新增 `test/runtime-limits.test.js`：本地 HTTP 服务验证 300KB 无上限下载、磁盘预留拦截、朗读上限生效。
- 设置字段 119 个；IPC 契约 80 个 handler、75 个 renderer 调用。

## 0.1.46 更新（统一路径解析 + 新电脑动态校验 + 多图视频时长修复）

- 新增 `core/paths.js` 与 `core/resources.js`：运行时、ffmpeg、ASR、提示词模板、工作区、模型目录统一走候选链，不再把某台电脑的绝对路径写死。
- 解析顺序：设置项 → 环境变量（`AICODER_RUNTIME` / `AICODER_WORKSPACE` / `AICODER_MODEL_DIRS` / `FFMPEG_PATH`）→ 安装包 `resources/runtime` → 随包 `runtime`；自定义目录缺文件时自动回退到随包资源。
- 工作区支持 `~`、`%VAR%`、相对路径展开；设置里的旧电脑路径不存在时，自动回退到数据目录工作区，并在 UI 标注“设置路径不可用已回退”，不静默改用户配置。
- 新增 `runtimeDir` 设置和“选择 / 清空”按钮；模型启动、媒体处理、ASR、`check:run` 全部从动态解析结果取路径。
- 新增 `paths:doctor` 与设置页“检测路径与资源”：输出工作区来源、数据目录、运行时候选、llama/ffmpeg/ASR/模板真实文件与大小、模型目录、JDK/SDK/Gradle 状态。
- `toolchains` 的 JDK/SDK/Gradle 路径也统一支持展开与环境变量；`apk_build` 的工程目录同样走 `paths.expand`，相对路径不再依赖启动目录。
- 新增 `test/paths.test.js`：覆盖旧路径失效回退、环境变量优先级、相对路径展开、自定义 runtime 缺资源回退、媒体 ffmpeg getter。
- 新增 `tools/toolchain_paths.py`：Android 构建脚本不再写死 `jdk-17.0.21.1+2`、`build-tools/35.0.0`、`platforms/android-35`、`ndk/27.2.12479018`；JDK/SDK 依次查设置环境变量、`local.properties`、工程内 `tools/jdk`、`sdk`、`tools/sdk`，build-tools / platform / NDK 取可用版本。
- `build.ps1` 的并行编译数改为 `CODEAGENT_BUILD_JOBS` 或 CPU 核数，不再固定 `-j 8`；`build.py` / `pack_apk.py` 的 aapt2、d8、jar、keytool、zipalign、apksigner、llvm-strip 全部动态定位。
- 真实验证：用动态发现链重新跑 `build.ps1`，成功产出 29.4 MB 的 `AI-Coder-debug.apk`，v2/v3 签名校验通过。
- 修复 `video_compose` 多图合成只输出一帧、成片只有 0.14 秒的真实缺陷：改为每张图 `-loop 1 -t 秒数` 生成独立视频流，再用 `concat` 滤镜拼接；新增 `test/video-compose.test.js`，实测两张 2 秒图合成结果为 4 秒。
- 实测本地媒体链：TTS → 媒体探测 → 离线 ASR → 音频转码 → 图片缩放/旋转 → 多图视频合成 → 视频裁剪/抽帧，10 项全部通过。
- 设置页 JDK / SDK / 运行时目录 / APK 工程目录改为整行弹性布局，长路径不再被截断或挤成竖排按钮。
- 版本号改为 `0.1.46`；设置字段 109 个；IPC 契约 80 个 handler、75 个 renderer 调用。

## 0.1.43 更新（可配置 Android 构建工具链 + 真实 APK 构建验证）

- 新增 `core/toolchains.js`：统一解析 JDK、Android SDK、Gradle Wrapper 和 Gradle 缓存，不接受写死路径。
- 自动发现顺序：设置里的 JDK/SDK → `JAVA_HOME` / `ANDROID_HOME` / `ANDROID_SDK_ROOT` → 工程内 `tools/jdk`、`jdk`、`.jdk` → 工程 `local.properties` 的 `sdk.dir`。
- `apk_build` 现在会把 `JAVA_HOME`、`ANDROID_HOME`、`ANDROID_SDK_ROOT`、JDK/SDK 的 PATH 和可选 `GRADLE_USER_HOME` 注入 Gradle 或项目脚本；缺 JDK/SDK 时直接给出明确原因，不再让 Gradle 跑到一半才报环境错误。
- 设置页「执行、媒体与构建」新增 JDK 目录、Android SDK 目录、Gradle 缓存目录，以及“检测构建工具链”；显示 build-tools、platforms、platform-tools、NDK、aapt2 和 Gradle Wrapper 的真实状态。
- `sandbox_doctor` 增加“Android 构建链”一行，并把配置好的 JDK/SDK 注入运行时探测，因此 Java/javac 能被真实识别，而不是只看系统 PATH。
- 新增 `test/toolchain.test.js` 和 `test/apk-toolchain.test.js`：覆盖自动发现、环境注入、缺工具链必须拒绝构建。
- 真实验证：用 `E:\android-toolchain` 的 Temurin JDK 17.0.21.1 构建 `D:\codeagent` 的 APK，15 秒产出 `29.45 MB` 的 `AI-Coder-debug.apk`，`apksigner verify` 通过 v2/v3 签名校验。

## 0.1.42 更新（全量验证修复 + 命令引号修复 + 研究证据链加固）

- 修复 preload 事件白名单漏掉 `models:download`：模型下载进度现在能真正到达渲染层，不再是没有回调的死进度条。
- 修复模型停止时的 UI 异常：`classList.add('')` 会抛 `DOMTokenList` 错误并阻断“模型未加载”状态更新，现在停止后状态能正确回落。
- 修复 Windows 命令执行层的引号二次转义：`node -e "..."`、`python -c "..."` 这类命令以前会“退出码 0 却没输出”，现在能正确执行并保留真实退出码；新增 `test/runner-command.test.js` 防回归。
- 为 preload 事件回调加异常隔离：单个事件处理失败不会变成未捕获异常拖垮界面。
- `deep_research` 新增引用修复闭环：校验失败时让独立修复子智能体只修引用、不改事实，再复验；仍失败返回 `ok=false`，不再“有正文就算成功”。
- planner 增加 `search_query` 字段，reader 用短检索词而不是中文问句检索；中文版本/发布类问句自动补英文检索词，减少旧教程和下载站污染。
- 研究来源排序补强：官方 `releases.*` 页面获得更高权威分，GitHub Release 会为前三个候选仓库真实拉取 latest release，避免“最新版本”被旧页面带偏。
- 新增 `test/ipc-contract.test.js`：检查 renderer 调用都有 handler、监听事件都在 preload 白名单、主进程发送的事件都有人监听。
- 设置页新增“研究引用修复轮数”，默认 1，可在 UI 调 0 关闭。
- 验证口径：本地 34 个工具逐项调用、真实联网检索、真实 3B 模型代码任务、真实 Electron 窗口 33 项 UI/IPC 检查均已执行；无法真实构建 APK 的本机工具链缺口仍如实报告，不冒充可用。

## 0.1.40 更新（研究子智能体目标契约 + 引用校验）

- `deep_research` 的 planner 不再只拆关键词：现在必须输出研究目标、覆盖范围、明确不做的内容，以及每个子问题的 `purpose`（要支撑哪个判断）和 `expected_evidence`（需要什么类型的一手证据）。这些约束会原样传给 reader 和主研究智能体，减少“搜了一堆但不知道要提炼什么”。
- reader 继续独立联网检索，保留真实 URL 和编号来源；跨子问题的重复来源会去重，避免同一网页被反复引用。
- 主研究智能体只允许基于编号证据回答，必须用 `[n]` 标注；证据不足要说明，证据冲突要指出。
- 汇总后调用 `research.validateAnswer` 做引用编号校验：无引用、越界编号、证据为空、单域名过度引用都会明确提示“引用校验未通过”，不会把“看起来有来源”当成已核对。
- 新增 `test/deep-research.test.js`：验证规划目标/子问题目的会进入链路、带编号引用能通过校验、无引用回答会被明确标记未通过。

## 0.1.39 更新（代码任务自动修复闭环 + 拒绝假成功）

- `code_task` 新增验收失败后的自动修复闭环：初次 `test/build/lint/typecheck` 失败时，把**真实退出码、失败输出、验收命令、reviewer 问题和当前文件**交给独立修复子智能体，要求它按失败根因做最小必要修复，而不是重新设计项目或只给建议。
- 修复子智能体返回完整文件后，重新写入并复验；最多按设置里的“代码任务自动修复轮数”循环，单次调用也可用 `repair_attempts` 覆盖。设为 `0` 时只验收、不自动修复。
- 最终验收仍未通过时，`code_task` 返回 `ok=false`，并在输出中保留最后一次真实失败日志；不再把“文件写入了”当成“任务完成了”。
- 设置页「执行、媒体与构建」新增“代码任务自动修复轮数”，默认 2，可在 UI 调整；不是写死的性能限制。
- 新增 `test/code-task-repair.test.js`：用模拟子智能体验证“初次失败 → 修复 → 复验通过”和“修复后仍失败必须返回 ok=false”两条链路。

## 0.1.38 更新（沙盒运行时检测 + 安全边界补全）

- 新增 `sandbox_doctor`：只读检测 Node/npm/pnpm/yarn/bun、Python、.NET、Java、Go、Rust、Ruby、PHP、Perl、C/C++、CMake、Make、PowerShell、Bash、Docker、WSL；设置页新增“检测本机运行时”按钮，避免靠猜判断哪条执行链路可用。
- 修复命令路径护栏：除 `C:\...` 外，现在也拦截 `C:/...`、UNC `\\server\share` 和工作区外绝对路径；`https://` 不会被误判成盘符。
- 新增“清除敏感环境变量”开关，默认开启：即使关闭 HOME/TEMP 隔离，API Key、Token、密码、Cookie 等变量也不会自动传给子进程；可在设置里显式关闭。
- `run_project` 的 `preview=true` 改为只读识别，不再要求“允许代码执行”；真正执行仍受开关门禁。
- 说明：本次仍然没有把 Docker/WSL 伪装成已可用后端；`sandbox_doctor` 会如实报告本机是否具备条件。

## 0.1.37 更新（项目/代码沙盒执行增强）

- 新增 `core/sandbox.js`：工作区级执行沙盒，统一 cwd、脚本路径和命令绝对路径都锁在工作区内；拦截系统级破坏命令、`..` 越界和常见联网/安装命令（可配置）。
- 默认隔离每次执行的 HOME/USERPROFILE/TEMP/APPDATA、npm/yarn/pip 缓存到临时目录，避免测试、构建污染用户配置；执行结束自动清理临时 HOME。
- 新增真实改动文件追踪：每次执行前后扫描工作区，输出 created/modified/deleted 文件；`node_modules/.git/dist/build` 等目录跳过。审计日志写到本地 `sandbox/runs.jsonl`。
- 新增 `run_project`：自动识别 npm/pnpm/yarn/bun、pytest、Cargo、Go、Maven、Gradle、.NET、Ruby、PHP、Make、CMake，执行 test/build/lint/typecheck/run/install；支持 preview 预览命令、超时、退出码、耗时、stdout/stderr 和改动文件。
- `run_tests` 改为 `run_project` 的兼容入口，补上“设置未允许执行时必须拒绝”的门禁；`run_command` 也统一走沙盒，不再绕过代码执行开关。
- `run_code` 扩展 node/python/pwsh/bash/ruby/php/perl/go/rust/java/c/cpp/typescript；编译型语言先编译再执行，临时产物放在工作区 `.aicoder-sandbox` 并清理；Windows 同时有 python/py 时只在解释器缺失时回退。
- `code_task` 在 `apply=true` 写入成功后默认自动跑测试/构建做验收，失败日志直接回传；可传 `verify=false` 关闭。
- 设置页新增沙盒参数：隔离 HOME/TEMP、改动追踪、联网命令拦截、扫描文件上限、命令长度上限、内联代码上限、参数个数上限；全部可调，不锁线程/上下文/GPU。
- 说明：这是桌面工作区沙盒，仍以当前用户权限运行，不等同于虚拟机/容器。APK 侧继续使用 Android 应用私有目录与原生库；EXE 侧可以进一步接 Docker/WSL 容器后端，但本机当前没有 Docker 和 WSL 发行版，未把未验证的后端写成可用。

## 0.1.36 更新（全部本地档位模型源补全 + Git 仓库同步）

- 本地 10 个硬件档位（CPU16/32、GPU8/16/24/32/48/80/160/320）的 8 个功能角色全部带真实模型源：主智能体、代码、视觉、嵌入、重排、ASR、图片、视频。
- 新增图片/视频真实仓库入口并逐个 HTTP 200 核验：FLUX.2-dev、Qwen-Image-2.1、Wan2.2-T2V-A14B、Wan2.1-I2V-14B-720P、LTX-2.3。
- 新增通用规则覆盖 9B 复用、27B Q5/Q6、397B Q2、Embedding-4B、Reranker-4B、Qwen3-ASR，避免只认某个精确量化时链接缺失。
- 测试新增“本地档位 8/8 必须有模型源”的回归；云端档位保留 API/外部入口，不伪装成本地可下载模型。
- GitHub 仓库根目录与 `pc/` 子树同步到 0.1.36，源码、README、测试一致。

## 0.1.35 更新（全界面重排 + 模型真实下载源）

- 全界面重排：统一近黑石墨色、细边框、低阴影和 12px 圆角；顶栏、左侧导航、代码资源管理器、编辑器工具栏、浏览器地址栏、设置导航、命令面板、历史弹窗、状态栏全部对齐同一套间距与层级。
- 对话输入框重做：去掉原来“按钮和输入框挤一行 / 底部工具条占半屏”的布局，改为一张紧凑浮层卡片：上方单行自适应输入 + 圆形发送键，下方只留低强调的工具与联网/知识库/改文件开关；空输入框高度从 132px 收到 78px。
- 新增拖拽图片直接进对话（最多 8 张），不再只靠“图片”按钮；占位文案与真实能力一致。
- 浏览器新标签页重做：项目品牌、搜索框、快捷键和常用站点入口统一视觉；地址栏与标签栏同步收紧。
- 模型方案卡新增“下载 / 查看源文件”真实链接；模型库新增 7 个高配模型真实 HF 镜像源入口：
  - Qwen3.6-27B：`https://hf-mirror.com/unsloth/Qwen3.6-27B-GGUF`
  - Qwen3.5-397B-A17B：`https://hf-mirror.com/unsloth/Qwen3.5-397B-A17B-GGUF`
  - Qwen3-Coder-Next 80B：`https://hf-mirror.com/unsloth/Qwen3-Coder-Next-GGUF`
  - Qwen3-Coder-480B-A35B：`https://hf-mirror.com/unsloth/Qwen3-Coder-480B-A35B-Instruct-GGUF`
  - Kimi-K2.5：`https://hf-mirror.com/unsloth/Kimi-K2.5-GGUF`
  - Qwen3-Embedding-8B：`https://hf-mirror.com/Qwen/Qwen3-Embedding-8B-GGUF`
  - Qwen3-Reranker-8B：`https://hf-mirror.com/mradermacher/Qwen3-Reranker-8B-GGUF`
- 已实际核验的真实直链包括：Qwen3.5-9B Q4/Q8、mmproj、Qwen3.6-27B Q8（28.6GB）、Qwen3-Coder-Next Q4（48.5GB）、Qwen3-Embedding-8B Q8（8.0GB）、Qwen3-Reranker-8B Q8（8.7GB）；分片模型给到仓库页，页面内可选 Q2/Q3/Q4/Q6/Q8 分片。
- 设置页 `grid2` 表单修正：输入框不再 `width:100%` 把标签挤到上一行；左右两列标签、控件、单位恢复同一行对齐。
- 所有外链点击统一走 Electron `shell.openExternal`，不会在应用内弹出不可控的新窗口。
- 注意：UI 只做排版和交互修正，不锁线程、上下文、GPU 层数、超时、步数、工具输出、批量编辑等任何性能参数。

## 0.1.34 更新（模型库 + 功能矩阵 UI + 执行轨迹）

- 设置页重组为左侧分区导航：模型方案 / 模型库 / 远程通道 / 推理参数 / 工具 / 执行与媒体 / 联网检索 / 工作区 / 知识库。
- 「项目模型方案」改成 8 张功能卡：主智能体、代码子任务、视觉、嵌入、重排、ASR、图片、视频；每张卡同时显示本机推荐、全网备选、推荐理由和状态（已安装 / 同族可用 / 待下载 / 外部 GPU）。
- 修正“装的是 9B Q6，却把 Q4 标成已安装”的误报：只有量化一致才算已安装，量化不同标“同族可用”，并显示真实文件名。
- 新增真实模型库：Qwen3.5-9B Q4/Q8、Qwen3.6-27B Q4、Qwen3-Embedding-0.6B；卡片显示文件、大小、下载进度、取消；下载落到模型目录，扫描后可直接填入设置。
- 模型目录支持接入本机 AI Workflow Studio 的 models 目录；已有 9B Q6 会作为“同族可用”直接填入，不强制重复下载。
- 对话页新增右侧执行轨迹：实时显示工具调用、成功/失败和当前阶段；输入框改为上下分层，常用工具与联网/知识库/改文件开关不再挤压输入区。
- 「填入同名已安装文件」仍只填本机真实存在的文件，不改变推荐组合，也不锁线程、上下文、GPU 层数等参数。
- 模型档位从 CPU16 扩展到 48 / 80 / 160 / 320GB 显存与云端旗舰；每档都给出主选 + 次级 + 全网备选。研究口径：[Qwen3.6-Plus 官方模型卡](https://qwen.ai/blog?id=qwen3.6)（SWE-bench Verified 78.8、Terminal-Bench 2.0 61.6）、[Vals AI SWE-bench 2026-09](https://www.vals.ai/benchmarks/swebench)、[BenchLM SWE-bench 2026-08](https://www.benchlm.ai/benchmarks/swe-bench-verified)、[TensorFeed 2026-12](https://www.tensorfeed.ai/benchmarks/swe_bench)、[Stanford AI Index 2026](https://hai.stanford.edu/assets/files/ai_index_report_2026_chapter_2_technical.pdf)、BFCL-V4、Unsloth GGUF 模型卡。

## 0.1.33 更新（模型搭配研究与推荐矩阵）

- 新增 `core/model-advisor.js`：按 CPU 16/32GB、GPU 8/16/24/32GB 分档，直接给出“应该使用/下载”的模型组合，不再用已安装文件反推推荐。
- 主模型推荐 Qwen3.5-9B（Q4/Q8）：BFCL-V4 66.1%，明显高于 4B 的 50.3%；9B 同时原生支持视觉，配同家族 mmproj 才能启用。
- 代码档：16GB 显存可用 Qwen3.6-27B Q4（SWE-bench 77.2）；24GB 用 Q5，32GB 用 Q6；16GB 内存的纯 CPU 不硬塞 27B。
- 嵌入/重排用 Qwen3-Embedding-0.6B / Qwen3-Reranker-0.6B；ASR 用 Qwen3-ASR-1.7B，0.6B 作低延迟备选。
- 设置页新增「模型搭配建议」：先展示推荐组合、下载项和理由；已安装状态只作提示。可选的“填入同名已安装文件”不会改变推荐，也不锁线程、上下文、GPU 层数等参数。
- 新增 `test/model-advisor.test.js`：验证“只装 4B 也不会把 4B 当推荐主模型”、9B+同家族 mmproj 才能填入、24GB 档代码推荐 27B、32GB 显存单独成档。

## 0.1.32 更新（完整场景回归与票据修复）

- 修复 `toolSchemaLimit=0` 时绕过场景隔离的问题：即使全部扩展工具开放，纯项目扫描也不会看到图片/视频/联网工具。
- 本地项目内做视频转写/字幕时保留 `read_file`、`write_file` 等代码工具，不再把整个项目编辑链路收窄成纯转写。
- 联网预取后再用 `run_command` 发 `curl/wget/grep` 会被拦下，提示直接使用已检索资料。
- 新增混合场景回归测试：纯项目、项目+图片、项目+视频、项目+联网、项目+转写、系统提示/历史污染、扩展工具全开。
- 工具生成的图片/视频/音频会直接显示在对话气泡里，不再只给一行路径。
- 在线图片服务失败时自动重试一次，再降级为本地 SVG/PNG 示意图，并明确标注“降级”，不会把工具失败伪装成成功。

## 0.1.31 更新（本地项目与图片/视频/联网混合场景）

- 新增统一场景识别：本地项目任务默认只暴露代码工具；用户明确要求图片、视频、音频或联网资料时，才逐项放开对应工具。
- 纯项目扫描不会再被联网开关带成网页检索，也不会误调 `image_generate` / `image_edit`。
- 主进程的联网预取同样按场景判断：纯本地项目不预取网页；项目 + “查最新官方文档/开源实现”才联网。
- 纯图片/视频/音频任务在用户没有明确查资料时，不再暴露 `search_web` / `fetch_url`。

## 0.1.29 更新（长对话记忆 + 专业项目编辑）

- 长对话不再静默丢掉最早历史：`core/memory.js` 把早期用户目标、已记录的决定、涉及文件、执行命令和未解决项压成 `[长期对话摘要]`，继续放在 system 里。触发条数、摘要占上下文比例都可在设置里调整。
- 新增 `project_index`：扫描工作区生成项目地图（语言、行数、类/函数、入口、package scripts、测试线索），适合接手陌生项目和跨文件任务。
- 新增 `multi_edit`：一次事务性修改多个文件/多个位置，先全部校验 `old` 是否唯一，任一失败整批不写盘；支持备份、回滚和 dry-run。
- 新增 `run_tests`：自动识别 package/pytest/cargo/go/maven/gradle 测试或构建命令，改完代码后真实跑一遍并返回退出码和日志。
- 设置新增：长期摘要占上下文比例、长对话摘要触发条数、单次批量编辑上限、测试/构建超时。

## 0.1.25 更新（清除转写回合里的视频剪辑）

- 0.1.24 全链路实测已经成功转写，但模型先误调了一次 `video_edit`，再调 `audio_transcribe`。现在媒体任务的可选工具里同时排除 `video_edit`、`video_compose`、`video_generate`，不会再对一段 wav 做视频剪辑。
- 执行层白名单继续兜底：媒体任务手动拼任何非转写工具都会被拒绝并提示改走 `audio_transcribe`。

## 0.1.24 更新（转写执行层白名单）

- 0.1.23 实测模型又绕到 `video_edit`。这次不只收紧工具列表，还在 `execTool` 执行层加了本轮白名单：媒体任务只允许本轮已暴露的转写/探测工具，手动拼 `video_edit`、`read_file`、`run_command` 都会被直接拒绝并提示改走 `audio_transcribe`。
- 工具路由仍保留 `audio_transcribe` 优先，且不再暴露 `read_file`、`run_command`、`write_file`、`list_dir`。

## 0.1.23 更新（媒体任务强制单一入口）

- 0.1.22 实测里模型仍会绕路：先 `read_file` 被拦，再连续两次 `run_command` 跑 Python `AudioSegment` 查音频。说明只去掉 `read_file` 不够。
- 现在媒体任务（音视频路径 + 转写/字幕/听写，或“音频/语音”+“转写/字幕/识别”）从工具列表里同时移除 `read_file`、`run_command`、`write_file`、`list_dir`，只留下 `audio_transcribe`、`media_probe`、`tts_file`、`audio_edit` 等音频工具，外加搜索/抓取。
- system prompt 明确：转写只调用 `audio_transcribe`，禁止用 `run_command` 跑 Python/ffmpeg 做语音识别，禁止 `read_file` 读音视频。

## 0.1.22 更新（媒体任务直接路由转写）

- 只要问题里出现音视频文件名并带“转写/字幕/听写”，或者同时出现“音频/语音”和“转写/字幕/识别”，工具列表就不再向模型暴露 `read_file`。模型不会再出现先读 `.wav` 二进制、再改工具的多余回合，直接走 `audio_transcribe`。
- 保留 0.1.20 的 `read_file` 二进制拦截作为兜底；即使模型手工拼 JSON 调 `read_file`，也会得到明确指引。

## 0.1.21 更新（ASR 随包与打包路径修复）

- 0.1.20 实测暴露：源码目录里 `audio_transcribe` 能跑，但便携包把 `runtime/asr/**/model.*` 排除了，安装后转写会报“模型文件缺失”。现在用 `extraResources` 把 82MB 的 Paraformer 模型随包复制到 `resources/runtime/asr`。
- `media.js` 同时查找 `resources/app/runtime/asr` 和 `resources/runtime/asr`，源码运行与打包运行都能命中。
- 实测 `read_file` 现在已经拒绝 `.wav`，并提示改用 `audio_transcribe` / `media_probe`；模型在第二步确实改调了 `audio_transcribe`，失败原因正是随包模型缺失，本次修复后应通过。

## 0.1.20 更新（音视频误读拦截）

- 实测发现模型会把 `.wav` 当文本交给 `read_file`，导致先读二进制再转写。现在 `read_file` 对音视频直接返回“音视频不读文本，请用 audio_transcribe / media_probe”，避免无效调用。
- `read_file` 工具描述改成“读取文本文件；音视频不读，转写用 audio_transcribe”，让模型在选工具阶段就少走错路。
- 保留 0.1.19 的 `audio_transcribe` 和 system prompt 瘦身。

## 0.1.19 更新（ASR 工具与上下文瘦身）

- 新增 `audio_transcribe`：用内置 sherpa-onnx / Paraformer 中文离线模型转写音频或视频，返回全文、分段时间轴，可另存 txt；不联网。实测本地 TTS 生成的 4.6 秒语音转写成功，耗时约 1.7 秒。
- system prompt 只列本轮路由到的扩展工具说明，不再每次把 28 个工具描述全塞进去；默认路由下扩展提示从 2583 字符降到 641 字符。
- 音频/语音/字幕/听写类问题会自动路由 `audio_transcribe`，再按需带 `tts_file`、`audio_edit`、`media_probe`。
- `npm run audit`：168 个 JS、29 个工具、88 个设置字段。

## 0.1.18 更新（工具链补强与路由修正）

- 修复“设置了 6 个 schema，结果只剩 6 个核心工具”的问题：核心 6 个始终保留，`toolSchemaLimit` 改为“扩展工具”上限，默认仍为 6，按当前问题路由图片、视频、文档、知识库、代码任务、安全审计等工具。
- 新增 4 个真实工具：
  - `edit_file`：按原文精确替换，唯一匹配才写盘，支持全部替换和 dry-run，避免整文件重写浪费 token。
  - `file_info`：文件大小、时间、行数、字符数、SHA-256、前几行预览。
  - `document_extract`：抽取 docx、xlsx、pptx、odt/ods、epub、html、csv、txt；xlsx 按工作表输出制表符行；PDF 仅在系统有 `pdftotext` 时可用。
  - `http_request`：通用 GET/POST/PUT/PATCH/DELETE/HEAD，返回状态、响应头和正文，可核对用户 API/Webhook。
- 修复重复工具调用拦截过宽：只读/检索类工具允许重复；写文件按参数哈希区分，改同一文件不同内容不会被误判为重复。
- 实测：4 个新工具全部通过；docx/xlsx 真实样本抽取成功；`edit_file` 的 `$&` 特殊字符不被展开；HTTP 200 请求成功；审计通过 168 个 JS、28 个工具、88 个设置字段。

## 0.1.17 更新（流式 UI 稳定性）

- 流式渲染按内容哈希去重：同一帧内容没有变化时不再整块重写 Markdown DOM，减少生成过程中界面抖动与闪烁。
- 工具轮结束后，如果模型只回一句“已读取命中页正文 / 已搜索 / 正在抓取”之类过程占位，不再覆盖屏幕上已显示的真实正文；占位判断放宽到 120 字并支持句中关键词，避免带 Markdown 前缀的占位漏网。
- 原有 0.1.16 性能链路不变：`threads=0` 智能物理核+2、上下文 16384、Qwen 无思考模板。

## 0.1.16 更新（真实性能链路修正）

- 本机实测 4B Q8_0 的线程甜点不是 12 逻辑线程：6 线程约 47 秒、8 线程约 18 秒、12 线程约 47 秒。`threads=0` 现在按“物理核 + 2”智能选 8 线程，用户仍可手动覆盖。
- 找到 4B 慢的真正原因：官方 Qwen3.5 模板预填 `<think>`，即使 `--reasoning-budget 0` 仍先生成 100~200 个思考 token。关闭深度思考时改用预闭合 `</think>` 的 `runtime/prompts/qwen-no-think.jinja`，正文直接开始。
  - 本机简单问答：约 **47 秒 → 3.98 秒**，生成 token 数 **205 → 6**。
  - 完整 `read_file` 工具调用：冷启动约 52 秒，命中 prompt 缓存后约 **13.4 秒**，实际读回文件内容正确。
- 设置版本升到 3：旧配置里 `threads=8 / ctx=16384 / gpuLayers=0` 的组合会自动迁移为智能线程与全量 GPU；`ctx` 保留 16K 速度甜点，UI 改成 0 可切到模型原生 262144 上下文（更吃内存、更慢）。
- 去掉检索设置的 UI 上限：每路翻页、最多抓取页不再被 `max=10/30` 限制；单条消息占预算比例上限从 0.95 放宽到 1。
- `npm run audit` 仍通过：164 个 JS、24 个工具、88 个设置字段。

## 0.1.15 更新（设置补全与硬编码清理）

- 新增 `core/settings-schema.js` 作为全部默认值的单一来源；`npm run audit` 会自动核对 DEFAULTS、UI 收集字段和 `app.js` 引用的控件 id，防止设置漏项。
- 设置页补齐：远程模型、embedding ctx/batch、服务端口、模型加载/停止超时、上下文填充率、系统提示保留、单条消息占比、工具失败阈值、工具包文件数与大小、代码大纲文件数、研究深度/来源、图像与视频边界、API 监听地址、文件读取上限、备份上限、自动加载。
- 清理硬编码：模型加载 10 分钟、停止 5 秒、APK 构建 3600 秒、图像 2048px/4 张/150 步、视频 3840×2160/60fps/60 秒、研究 5 子问题/10 来源、9 个工具包文件/2MB 等，改为设置项或参数。
- 远程模型不再绕过智能体循环：远程只替换生成端点，工具、知识库、子智能体仍可用；`/v1` 基址、Bearer Key 和模型名已统一处理。
- 原生工具 schema 默认只灌 6 个、工具说明默认截 120 字；UI 可改“schema 上限 / 说明字数”，0 表示全部或全文。4B 模型不再每轮吃 6.6k tokens 的工具说明。
- 深度思考开关改为启动级 `--reasoning-budget`：关闭深度思考时强制 0，开启时使用 UI 的思考预算（-1=不限）；Qwen3.5 不再把大量 token 只花在 reasoning 上。
- `toolOutputCap=0` 现在表示不截断；`readCapMb=0`、`backupWorkspaceCapMb=0`、`imageMaxSide=0`、视频尺寸/帧率/时长为 0 均表示不限。

## 0.1.14 更新（并发与本地 API 修正）

- `chat:send` 增加请求格式校验，缺 `text`/附件时直接返回错误，不再把 `undefined` 送进模型。
- `ensureChat` 加并发锁：两个请求同时发现模型未加载时，只启动一次，避免双实例抢端口和内存。
- 本地 OpenAI 兼容 API 监听失败时清空服务句柄，不会出现“上次端口占用失败，下次仍报已启动”。
- 嵌入模型的 `ctx`/`batch` 改为设置项 `embedCtx`/`embedBatch`，不再写死 1024/512。

## 0.1.13 更新（检索预算与重试预算修正）

- 修复空回答重试预算会超过用户「最大生成」的问题：`minAnswerTokens=768`、`maxTokens=64` 时，重试不再偷偷按 768 生成，改为取两者较小值。
- 联网检索总预算不再硬顶 60000，按 `ctx × 2` 放大；资料来源块上限也不再固定 16000，按上下文比例。
- 新增「最多抓取页」设置项，`每路翻页` 不再被界面限制为 3 页。
- `store.safeJoin` 的 Windows 路径边界改为大小写不敏感，`C:\ws` 与 `C:\WS` 视为同一根。

## 0.1.12 更新（代码审查与结构整理）

- 修复模型启动失败要等满 10 分钟才报错的问题：llama-server 提前退出时立即失败，并等旧进程真正退出后再启动新实例。
- 修复智能体命令工作区边界：`C:\ws` 与 `C:\ws-evil` 这类相似前缀不再误判为同一目录；Windows 大小写不敏感比较。
- 修复 `download_file` 的同类路径边界漏洞，下载目标必须是工作区内的真实子路径。
- 去掉 `run_command` 的 120 秒硬顶、模型扫描的 64 层/2 万文件硬顶、推荐线程的 8 线程硬顶；统一由设置或模型规模决定。
- 工具结果回填不再固定截断 6000 字，改按 `toolOutputCap`；上下文裁剪仍由 `fitMessages` 统一兜底。
- 新增 `scripts/audit.js`（`npm run audit`）：语法、工具注册/重名、路径边界回归一次跑完。
- 新增 `docs/ARCHITECTURE.md`：目录职责、对话链路、工具契约和数据边界。
- 修复 `video_generate` 只给 `images`、不给 `prompt` 时被误判为空输入的问题。

## 0.1.11 更新

- 新增 `code_task` 子智能体工具：planner 先给出目标、步骤和验收，coder 产出可直接落地的完整文件，reviewer 独立挑错；默认只给方案不改盘，`apply=true` 才写，`reviewer=needs_fix` 时默认暂缓写入，`force=true` 才越过。
- `code_task` 写入前保留 `.bak-时间戳` 备份；拒绝绝对路径和越界路径。
- `run_command`、`search_web`、`fetch_url` 的超时、检索页数和输出预算改为读设置，不再在代码里写死。
- 工具总数 24 个。

## 0.1.10 更新

- 新增 `video_generate`：把主题拆成 1-6 个画面（也可直接给 `images`），生成/选择画面后用本地 TTS 旁白，再用 ffmpeg 加轻推镜头合成 mp4。不是视频扩散大模型，画面来自文生图 + 分镜。
- 「生成」菜单新增「AI 分镜视频（文生图+旁白）」：输入框写主题，选保存位置即可；不需要先准备图片。
- 免费在线图像通道没有 Token 时每 45 秒限 1 张，所以默认只生成 1 个画面，避免超时或反复限流。
- 0.1.10 的便携 EXE 已内置 `runtime/ffmpeg/ffmpeg.exe`；实测生成 1280×720、6.4 秒、H.264+AAC 的带旁白 mp4，不再出现“内置 ffmpeg 不可用”。

## 0.1.9 更新

- 推理型模型（Qwen3.5 等）如果把 token 全花在思考上导致正文为空，会按「空回答重试预算」自动关闭思考再重试一次；预算可在设置里改，0 表示关闭。
- `image_generate` 在未配置 Stable Diffusion WebUI 时，可走免密在线生成（`image.pollinations.ai`）；中文提示词会先让本地模型转英文，免费通道每 45 秒 1 张，填 Token 可一次多张。提示词会发送到该在线服务，可在设置里关闭。
- 智能体步数不再在代码里硬顶 20，改为完全按设置值执行。

## 运行

```powershell
npm install
npm start
```

需要本地模型时，把 `.gguf` 放进 `runtime/` 或在「设置 → 模型」里选择；推理由仓库内 `runtime/llama/llama-server.exe` 启动。

## 性能参数

「设置 → 推理参数」里的上下文长度、CPU 线程、最大生成、智能体步数都由用户填写，保存后不会被启动流程覆盖。`最大生成 = 0` 表示不限；上下文 `0` 表示使用模型默认值。

## 本地音视频

- 「音视频」：导入音频/视频并离线转写（sherpa-onnx + Paraformer）
- 「生成」：本地 TTS、图片+旁白合成视频、视频抽帧、媒体信息
- ffmpeg 现在随包放在 `runtime/ffmpeg/ffmpeg.exe`，打包后不再依赖 `node_modules`；`media.js` 会优先用它
- 离线转写仍依赖 `sherpa-onnx-node` 与 `runtime/asr`，缺任一项目前会明确报错而不是静默失败

## 可调用工具

内置工具随 EXE 打包（`tools/*.js`），启动即加载，目前包括：

- 研究编排：`deep_research`（planner 拆题 → reader 分别联网检索提炼 → 主模型汇总，带编号来源）
- 代码子智能体：`code_task`（planner 目标/验收 → coder 完整文件 → reviewer 独立挑错；默认不写盘）
- 本地知识库：`kb_search`（带 [K1] 证据检索）、`kb_add`（把工作区文本文件入库）、`kb_list`（查看资料）、`kb_remove`（按 id 或标题删除）
- 文件/代码：`glob_files`、`grep_files`、`code_outline`、`binary_inspect`、`download_file`
- 安全审计（防御性）：`security_audit`、`dependency_audit`、`http_audit`
- 媒体：`media_probe`、`tts_file`、`image_edit`、`image_generate`、`video_generate`、`video_compose`、`video_edit`、`audio_edit`
- 执行与构建：`run_code`（默认关闭，需在设置里勾选高风险开关）、`apk_build`

用户也可以把自己的工具放进 `%APPDATA%/AICoder/tools`，或在「设置 → 工具与动态参数」填一个可信的 https 清单 URL，首次启动/保存时按清单下载到该目录。

`download_file` 采用流式写入和断点续传，默认按磁盘余量，不再有固定的 100MB/2GB 上限；需要硬上限时在工具参数 `max_mb` 或设置里的「下载上限」填值。

清单格式：

```json
{
  "tools": [
    { "file": "json_format.js", "url": "https://example.com/tools/json_format.js", "sha256": "可选" }
  ]
}
```

每个工具模块导出 `{ name, description, parameters, run }`，`parameters` 用 OpenAI function schema。远程工具会在本机执行，等同安装插件，只填可信来源。

## 动态发现

模型目录不再写死盘符：支持「添加模型目录」「添加模型文件」、递归扫描深度/上限（设置里可改）、符号链接与去重。扫描显示文件名，不再被 GGUF 元数据里的模型名覆盖。

## 打包

```powershell
npx electron-builder --win portable --config.electronDist=node_modules/electron/dist
```

产物在 `dist/`，不要提交 `node_modules/`、`dist/`、`runtime/` 与本机调试截图。

## 0.1.67 辅助模型与多模态

- 新增「辅助多模态模型」与「联网研究辅助模型」两个独立槽位，设置页可选模型、mmproj、端口、上下文和超时；留空即不启动，不占主模型内存。
- 图片：主模型配了同家族 `mmproj` 时由主模型直接看图；没配时自动交给 LFM3-Omni-2B 先识别成文字，再进主模型。`mediaEngine` 可强制 `auto / aux / main`。
- 音频附件：配置辅助多模态模型后由 LFM3-Omni-2B 转写；未配置时保留原有 `input_audio` 直传路径。
- 联网研究：配置 Fathom-Search-4B 后，`deep_research` 的 planner 改由它拆子问题和中文检索词；失败会自动回退主模型，并在研究 trace 里标注 planner 引擎。
- 实测：LFM3-Omni-2B Q5_K_M + mmproj-bf16 在 CPU 上通过图片 OCR、中文语音转写；Fathom-Search-4B Q5_K_M 在 `/no_think` 下稳定输出中文研究计划 JSON。
- 注意：LFM3-Omni 的 OCR 精度低于 Qwen3.5-9B+mmproj，定位是“没配主视觉投影时的兜底”和音频/视频理解，不替代主模型做工具调用。

## 0.1.68 / 0.1.69 直接研究链与轨迹状态

- 用户点名 `deep_research` 或说“深度研究 / 多源研究”时，不再让主模型自由选工具，直接进入研究子智能体：Fathom planner 拆题 → 多路 reader 检索 → 主模型只基于编号证据汇总 → 引用校验与修复。避免小模型误选 `run_command` 后空转。
- 研究链在正文和右侧“执行轨迹”里显示同一条 `deep_research` 状态；完成或失败会更新为“完成 / 失败”，不再一直停在“执行中”。
- 0.1.68 实测：Fathom-Search 辅助模型真实启动在 18082 端口，planner 输出 3 个子问题，reader 各拿到 5 条来源，最终答案带 `[n]` 引用；0.1.69 修正轨迹状态去重。

## 0.1.70 去掉研究链的隐藏硬限制

- 直接“深度研究”入口不再写死 `depth=3`、`max_sources=6`，完全读取设置里的“研究最大子问题 / 研究最大来源”。
- `research.collect` 把“最多抓取页”和“最终入选来源数”拆开：以前 `maxPages=5` 会把最终来源截到 5 条，现在 `maxResults` 独立生效，设置 10 条就能拿到 10 条。
- planner 的输出预算随子问题数动态放大（至少 600 token，每个子问题 220 token），避免 5 个子问题的 JSON 被截断。
- 模型上下文建议不再硬压在 16K：按原生上下文和可用内存动态推导，最终仍由用户设置决定。



