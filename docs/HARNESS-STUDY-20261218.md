# Harness 研究与吸收清单（2026-12-18）

## 0. 这份文档回答什么

不是“我们准备做什么”，而是先回答三个问题：

1. 当前公开影响力最大的一批 harness 到底强在哪；
2. 我们 `D:\codeagent\pc` 的真实代码现在是什么结构；
3. 哪些优点值得吸收、哪些不该照搬、先补哪一块。

研究对象是 2026 年公开可查、架构有代表性的项目与论文，不把“ star 多”当成唯一标准。

## 1. 研究范围

| 对象 | 代表性 | 关键设计 |
| --- | --- | --- |
| DeepSeek Harness（dsh） | 2026-08 开源，MIT，公开报道 2 天 9.5 万 star，230+ workspace 成员 | 一切皆插件；Cordis 微内核；append-only 会话日志；Trajectory；恢复/分叉/回放；标准/Code/极简/创造四种模式 |
| OpenAI Codex Harness | 2026-08 开源，Apache-2.0 | 把 agent loop 变成可嵌入产品的 app-server；JSON-RPC；流式事件；中断；自定义工具；人类审批；上下文压缩与推理保留 |
| Claude Code / harness-books | 闭源产品，但有公开设计分析 | query loop；45+ 工具；7 层权限；26 个 Hook 事件；4 层记忆；compact；subagent；skills；MCP；验证进入完成定义 |
| OpenHands | 78k+ star，9M+ 下载 | Docker/runtime 沙箱；Local/Remote Workspace 同一接口；Event-sourced state；agent-server HTTP/WS；security/confirmation；condenser；插件市场；控制面 |
| LongHorizon-Harness | 2026-08 论文/工程 | Manager-Executor-Auditor；每轮 executor 全新上下文；auditor 只读检查真实环境；verified state store；审计报告是唯一跨轮记忆 |
| Pydantic AI Harness | 2026 | 80+ capabilities；Coder 由文件工具、持久 shell、仓库指令、委托、上下文控制组合；同一 agent 可本地/云沙箱 |
| Codewhale / Pi / Goose / OpenCode | 2026 热门终端 harness | permission modes（Ask / Auto-Review / Full Access）；`/receipts` 列出每个文件/命令/网络/MCP 调用；极简内核 + 扩展 |
| arXiv 2605.26112《From Model Scaling to System Scaling》 | 系统级 harness 框架 | 记忆、上下文构造、技能路由、编排、验证治理；上下文治理不是“窗口越大越好”；记忆要防 stale-but-confident |
| UC Berkeley CS 294-25 Harness 课程 | 2026 春季 | harness 四张映射：context assemble、gate actions、execute、persist；五层视图：surface / loop / safety / state / backend |

来源：

- https://deepseek.com/harness/en/
- https://www.freecodecamp.org/news/what-is-an-agent-harness/
- https://36kr.com/p/3948952877661575
- https://harness-books.agentway.dev/book1-claude-code/exported/book1-claude-code.pdf
- https://docs.openhands.dev/enterprise/architecture
- https://arxiv.org/html/2511.03690
- https://arxiv.org/pdf/2605.26112
- https://codex.danielvaughan.com/2026/08/10/longhorizon-harness-manage-execute-audit-codex-cli-fresh-context-verified-state-long-horizon-tasks/
- https://odel.app/modules/ryanalberts/agent-harnesses
- http://scalable-ai.eecs.berkeley.edu/assets/lecture_slides/lecture_25.pdf

## 2. 我们项目的真实结构

| 文件 | 规模 | 实际职责 |
| --- | --- | --- |
| `main.js` | 1,844 行 / 93 KB | Electron 主进程、IPC、研究预取、模型服务、会话、设置 |
| `core/agent.js` | 1,553 行 / 86 KB | system prompt、工具 schema、工具循环、上下文裁剪、空回答兜底、媒体补齐 |
| `core/task-ledger.js` | 490 行 / 24 KB | 任务台账、事件哈希链、检查点、验收命令、关闭校验 |
| `core/memory.js` | 119 行 / 5 KB | 确定性摘要：目标、决定、文件、命令、未解决项 |
| `core/mcp.js` | 169 行 / 6.8 KB | 最小 stdio MCP 客户端：initialize、tools/list、tools/call |
| `core/repomap.js` | 263 行 / 11.8 KB | 正则符号提取、引用频率、导入图；无 tree-sitter |
| `core/sandbox.js` | 323 行 / 12.8 KB | 工作区路径锁定、危险命令过滤、联网命令拦截、独立 HOME/TEMP |
| `tools/code_task.js` | 349 行 / 17.7 KB | planner → coder → reviewer → apply → verify → repair；coder 输出完整文件 |
| `renderer/app.js` | 3,639 行 / 187 KB | 单页 UI、对话、设置、模型库、轨迹 |

关键代码事实：

- `agent.js` 的工具循环从第 1298 行开始；`toolChoice` 默认是 `auto`（第 1308 行），模型不调用工具时没有确定性兜底。
- 台账只在模型主动调用 `task_ledger` 后才被追踪（`noteLedger`，第 1277 行）；进入循环前不会自动建账。
- `TOOL_PROMPT` 第 50、52、55 行分别要求“三步以上先建账”“跨文件用 code_task”“长任务先建账”，但都是提示词，不是强制编排。
- `main.js` 第 1085 行只把研究资料拼进 `extra`，然后交给主模型；没有“研究结果 → 代码改动”的桥。
- `code_task` 的 coder 必须输出完整文件（第 195 行），不是 diff；大文件项目很难整体重写。
- `code_task` 的 reviewer 是文本审查（第 222 行），不是独立环境审计；真正的验收靠 `run_project` 命令。
- `task-ledger.js` 有事件哈希链和崩溃重放，但记录的是任务事件，不是“模型看到的全部上下文”。
- `mcp.js` 只有 stdio，没有审批、项目 allowlist、streamable HTTP。
- `sandbox.js` 明确写“工作区级隔离，不是操作系统级虚拟机”（第 4 行）。

## 3. 差距矩阵

| 能力 | 头部 harness 的做法 | 我们现在的状态 | 结论 |
| --- | --- | --- | --- |
| 长任务编排 | LongHorizon：Manager 规划、Executor 每轮新上下文、Auditor 只读核验真实环境 | 单 `runTurn` 循环；计划/台账靠模型自觉；没有 auditor | **P0 必须补** |
| 研究到落地 | Codex/Claude Code：研究、计划、编辑、测试是一条闭环；研究不是终点 | 研究只注入上下文；`code_task` 要模型主动调用；没有 research→patch 桥 | **P0 必须补** |
| 完成定义 | harness-books：验证必须进入完成定义；模型自述不算 | `task_ledger.verify` 只认真实命令，但只有模型主动建账才生效 | **P0 把“自动建账 + 自动验收”接上** |
| 会话可回放 | dsh：append-only 记录 system prompt、推理、工具、子 agent、每次上下文注入；可 replay/fork | 任务台账有事件链；UI 轨迹只有一行活动；没有完整上下文事件 | P1 |
| Hook 生命周期 | Claude Code：26 个事件，PreToolUse/PostToolUse/Stop 可阻断 | 没有 Hook | P1 |
| 权限治理 | Claude Code 7 层；Codex 人类审批；Codewhale Ask/Auto-Review/Full Access | 工作区路径 + 危险命令 + 联网命令过滤；没有按工具风险分级、会话/项目 allowlist | P1 |
| Receipts / 审计 | Codewhale `/receipts`；OpenHands 控制面审计 | task-ledger 有事件；没有“每个文件/命令/网络/MCP 调用”的统一收据 | P1 |
| 上下文治理 | arXiv 2605.26112：相关性、紧凑、可追溯、新鲜度；防 stale memory | `fitMessages` 丢最早消息 + 确定性摘要；没有来源标注和时效惩罚 | P1 |
| 记忆可信 | Claude Code：CLAUDE.md + 实时 glob/grep 复核；论文：staleness penalty | `memory.js` 是启发式摘要；没有“记忆可能过期”的运行时校验 | P1 |
| 插件化 | dsh：模型/工具/会话/沙箱/循环/UI 全是插件 | 工具硬编码在 `TOOL_SCHEMAS` + `toolbox`；循环写死在 `agent.js` | P2，先做轻量 capability registry |
| 沙箱后端 | OpenHands：Local/Remote Workspace 同一接口，Docker/远程 | 只有本地工作区级隔离 | P2 |
| 产品嵌入 | Codex app-server / ACP / JSON-RPC | Electron 单体；没有 app-server 协议 | P3 |
| MCP 治理 | Claude Code/Codex：审批、allowlist、HTTP transport | 最小 stdio 客户端 | P1/P2 |
| 符号索引 | tree-sitter / LSP | 正则 repomap | P2 |
| 多 agent | Claude Code 同步委托/后台/Swarm；OpenHands 多 agent | 只有 `code_task` 的 planner/coder/reviewer 串行链 | P1 |

## 4. 值得吸收的优点

### 4.1 先吸收：Manager-Executor-Auditor

这是对我们“长任务验收不通过”最直接的解药。

- **Manager**：拿原始任务 + 已验证状态，只产出下一个子任务，不产出一整份长计划。
- **Executor**：每轮全新上下文，只做当前子任务；失败只损失一轮。
- **Auditor**：只读检查磁盘、测试、命令输出，不信任 executor 自述；审计报告写入 verified state。
- **Verified state store**：只存已核验事实，作为下一轮 Manager 的唯一跨轮记忆。

对应到我们：

- 新增 `core/orchestrator.js`：管理 Manager/Executor/Auditor 生命周期。
- 新增 `core/auditor.js`：检查文件存在、diff、测试退出码、命令输出；生成结构化审计报告。
- `task-ledger` 增加 `verified_state` 区段：只允许 auditor 写入。
- `runTurn` 在进入工具循环前调用 orchestrator；研究请求先完成 research，再进入 executor。

### 4.2 吸收：append-only 运行日志，不是只记任务状态

dsh 的强点不是“有日志”，而是“模型看到的一切都能从日志重建”。

我们不需要记录每个 token，但至少要记录：

- 本轮 system prompt 的 hash 与关键段落；
- 注入的研究来源、知识库命中、记忆摘要；
- 每次工具调用的参数、结果摘要、退出码、耗时；
- 每次文件写入的路径、前后 hash、diff 摘要；
- 子 agent 的输入/输出摘要。

这会让“验收”从“看模型说了什么”变成“看事件链能重建什么”。

### 4.3 吸收：三个 Hook 就够起步

不要一上来做 26 个事件。先做：

- `PreToolUse`：危险工具、工作区外写入、联网命令，可阻断并要求审批。
- `PostToolUse`：记录结果、触发自动验收、发现“工具成功但文件没变”。
- `Stop`：任务声称完成时，检查是否真的产出文件/通过验收；不通过就拒绝结束。

这正是 harness-books 说的“验证必须进入完成定义”。

### 4.4 吸收：权限分级，不是一张危险命令黑名单

Codewhale 的 Ask / Auto-Review / Full Access 和 Claude Code 的 7 层规则都说明：权限要按动作风险分级，不是只过滤 `format`、`del`。

最低限度分四级：

- 只读：read/list/grep/glob。
- 工作区内写：write/edit/multi_edit。
- 执行：run_command/run_project/run_tests。
- 外部副作用：联网、MCP、下载、安装、发消息。

每级有独立的默认策略和审批入口；项目 allowlist 按工作区隔离。

### 4.5 吸收：上下文治理要有来源和新鲜度

`fitMessages` 目前是“超预算就从最早开始丢”，`memory.js` 是“抽关键词”。这能省 token，但不能回答：

- 这条记忆是什么时候验证的？
- 它依赖的文件/接口还在吗？
- 这条来源和被删掉的旧结论冲突吗？

最低限度给每个上下文块加 `source / captured_at / verified_at / confidence`，检索时对过期项降权；涉及文件/接口的记忆，使用前用 glob/grep/read 复核。

### 4.6 吸收：轻量 capability registry，不照搬 Cordis

dsh 的“一切皆插件”很强，但 230+ workspace 的重构不适合当前项目。

我们可以先做一层轻量注册表：

- 每个工具声明 `name / risk / requires / platform / sandbox / approval`。
- 每个引擎声明 `role / capability / context / device`。
- 每个 UI 面板声明 `id / slot / permission`。
- 由注册表生成工具 schema、设置项和审批策略，而不是三处各写一遍。

这能拿到“可替换”的主要收益，不承担 Cordis 的全部复杂度。

## 5. 不该照搬的部分

| 不照搬 | 原因 |
| --- | --- |
| 完整 Cordis 插件内核 | 230+ 包、全量插件生命周期，对当前 Electron 单体是过度设计；先做 capability registry |
| 26 个 Hook 事件 | 先做 3 个关键 Hook，等有真实插件生态再扩 |
| Kubernetes/控制面 | 我们是本地桌面应用，不是企业多租户平台 |
| 每个 token 都事件溯源 | 存储和性能成本高；记录决策、工具、上下文块、文件 diff 即可 |
| 把 reviewer 当 auditor | reviewer 是模型文本审查，会自我背书；auditor 必须读真实环境 |
| 用“更大上下文”解决长任务 | 论文和 LongHorizon 都证明：上下文治理和 verified state 比窗口大小更重要 |

## 6. 建议的落地顺序

### P0：让“研究→实现→验收”真的闭环

1. `core/orchestrator.js`：Manager-Executor-Auditor。
2. `core/auditor.js`：文件存在、diff、测试退出码、命令输出、验收项逐条核验。
3. `task-ledger` 增加 `verified_state`，只允许 auditor 写。
4. `main.js` 研究完成后，若意图包含“补到项目/实现/落地”，自动进入 orchestrator，不再只把资料丢给主模型。
5. 用同一句 4B 提问复跑：工具轨迹非空、文件真实变化、验收命令通过。

### P1：执行可信层

1. `PreToolUse / PostToolUse / Stop` 三个 Hook。
2. 四级权限 + 项目 allowlist + 审批 UI。
3. 每次请求的 correlation id + receipts。
4. 上下文块来源/新鲜度标注；记忆使用前复核。

### P2：可替换与隔离

1. capability registry（工具/引擎/UI 三张表）。
2. Local/Remote Workspace 接口；Docker/Job Object 后端。
3. MCP 审批、allowlist、streamable HTTP。
4. tree-sitter 增量索引。

### P3：产品化

1. app-server / JSON-RPC / ACP 入口。
2. 轨迹 UI 的 replay/fork/resume。
3. 远程/多机运行与成本/预算控制。

## 7. 当前结论

- 头部 harness 的差距不在“工具数量”，而在 **编排、审计、权限、可回放、上下文治理**。
- 我们已经有不错的零件：任务台账、code_task、深度研究、沙箱、媒体链。
- 缺的是把这些零件串成“可验证的闭环”的那一层。
- 所以下一步不是再加模型或工具，而是先补 **Manager-Executor-Auditor + 自动台账 + research→patch 桥**。
