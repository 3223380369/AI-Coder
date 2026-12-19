# AI 码匠 · 电脑版架构（0.3.43）

## 目录职责

```
pc/
  main.js             Electron 主进程入口：窗口、IPC 注册、模型服务、本地 API
  main/ipc/           按域注册 IPC：sessions/chat/workspace/kb/media/dialogs/system/panels
  preload.js          只暴露 window.api.invoke / send / panelsSync / on 的白名单桥
  core/
    settings-schema.js 全部设置默认值与默认系统提示的单一来源
    store.js          设置、工作区、会话、回收站、路径边界
    agent.js          对话循环、上下文预算、工具循环、空回答兜底；不再内联工具目录
    agent-media.js    媒体意图、数量/时长、旁白、文件名、真实产物补全；execTool 由 agent 注入
    tool-catalog.js   核心工具 schema、别名、路由规则、schema 选择
    hooks.js          PreToolUse / PostToolUse / Stop 生命周期钩子
    orchestrator.js   Manager-Executor-Auditor 长任务编排与完成门
    auditor.js        文件改动、命令退出码、验收项的独立审计
    task-ledger.js    任务台账、事件哈希链、检查点、验收状态
    research.js       多来源检索编排、打分、去重、正文抓取与来源校验
    research-text.js  查询归一化、HTML 正文提取、URL 规范化、域名与内网判断
    research-engines.js 搜索/论文/代码/学术源适配器与结果解析
    research-realtime.js 汇率、金价、天气实时数据接口
    kb.js             本地知识库与向量检索
    media.js          TTS、ASR、ffmpeg 合成/抽帧/探测
    runner.js         受限命令执行与 Node 片段执行
    toolbox.js        内置/用户工具的加载、清单、执行与钩子接入
    sandbox.js        工作区路径锁定、危险命令过滤
    engine-registry.js 推理引擎注册表
  tools/              40 个可被模型调用的工具，每个导出 name/description/parameters/run
  renderer/           无 Node 权限界面：index.html + boot-panels.js + app.js + styles.css
  renderer/panels/    设置面板静态片段：模型 / 运行时 / 数据三组，由主进程读取、启动时同步挂载
  renderer/modules/   领域面板与渲染层：browser/knowledge/workspace/model-library/engines/model-roles/media-tools/chat-render/chat-flow/settings-form/sessions；工厂模块由 app.js 注入依赖
  assets/             Monaco、图标、广告规则
  runtime/            llama-server、ffmpeg、ASR（不入库，按需下载/随包）
  scripts/            audit、structure-check 等静态检查
  docs/               架构、设置分类与审计记录
```

## 分层边界

- `renderer/` 只能通过 preload 白名单调用主进程，不能直接 require `core/`。
- `core/` 不能反向依赖 `renderer/`。
- `renderer/modules/` 的工厂模块不在加载阶段触碰 DOM，只导出少量动作；`app.js` 在启动时注入 `api/$/toast` 等依赖并调用 `bind`。脚本必须按 `index.html` 中的顺序在 `app.js` 之前加载。
- 设置面板不是工厂模块：`renderer/boot-panels.js` 在 `app.js` 之前同步挂载 `renderer/panels/` 的三段固定 HTML。同步挂载是必要的，因为 `app.js` 顶层就会绑定这些控件，不能等到 `DOMContentLoaded` 后再异步插入。
- `main/ipc/panels.js` 只读固定文件并缓存，不接受路径参数；异步 `ui:panels` 与启动同步 `ui:panelsSync` 返回同一份缓存。
- `tools/` 只通过 `ctx.workspace` 访问工作区；写文件走 `store.writeFile` 的 `safeJoin`。
- `main.js` 只负责窗口/生命周期与注册；会话、对话、工作区、知识库、媒体、对话框、系统壳层、界面面板的 handler 放在 `main/ipc/`，依赖通过参数注入，不直接引用主进程全局。
- 会话索引同时保存 `createdAt` 和 `updatedAt`；打开会话、原样重复保存都不改时间，只有消息内容真正变化才更新“最近”时间，历史列表同时显示创建与最近。
- 每条消息自带 `ts` 并随会话落盘，历史消息显示发送时的真实时间；旧消息没有时间戳时不显示时间，绝不用打开时间冒充。
- `core/agent.js` 负责“怎么对话”，`core/agent-media.js` 负责媒体任务的确定性判断与补全，`core/tool-catalog.js` 负责“有哪些工具、何时暴露哪些工具”，`core/hooks.js` 负责“每次工具调用前/后必须执行什么”。媒体模块不反向引用 `agent.js`，工具执行函数由 agent 以依赖注入传入。
- `core/research.js` 只保留研究编排：选择来源、并发抓取、重排、去重、正文截断、引用校验和台账。查询清洗与 HTML/URL 解析在 `research-text.js`；各搜索源、论文源、代码源和实时数据源的适配在 `research-engines.js`；汇率、金价、天气在 `research-realtime.js`。适配器只接收 `fetchText` 和设置，不反向依赖编排层。
- `core/orchestrator.js` 的完成门顺序：执行子智能体 → 独立审计 → Stop 钩子 → 台账记录；任一步失败都不能声称闭环。

## 一次对话的路径

1. Renderer 发 `chat:send`，主进程先做检索/知识库（可选），再交给 `core/agent.runTurn`。
2. `agent` 组装 system + 历史 + 当前消息，按 `ctx/promptReserve/contextFill` 裁剪。
3. `tool-catalog.selectToolSchemas` 根据本轮意图决定暴露哪些扩展工具；核心工具始终保留。
4. 有原生 `tool_calls` 时优先走标准通道；否则兼容一行 JSON / 块格式。
5. 每个工具调用先过 `hooks.beforeTool`，执行后过 `hooks.afterTool`；前置拒绝时工具不执行。
6. 每个工具结果回到消息栈，最多 `agentSteps` 轮；最后一轮强制 `tool_choice=none`。
7. 正文为空时关闭思考、用 `minAnswerTokens` 重试一次；结果经 `cleanPlaceholder` 后回传。

## 工具契约

- 每个模块导出 `{ name, description, parameters, run }`，`parameters` 用 OpenAI function schema。
- 工具只能通过 `ctx.workspace` 访问工作区；写文件走 `store.writeFile` 的 `safeJoin`。
- 高危能力默认关闭：`run_code` 要设置 `allowCodeExec`；`code_task` 默认不写盘。
- 工具总数以 `node -e "console.log(require('./core/toolbox').all().length)"` 为准，不在文档里写死。

## 生命周期钩子

工作区放 `hooks.json` 即启用，示例：

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "run_code|run_project", "command": "node hooks/deny-danger.js", "timeout_sec": 10 }
    ],
    "PostToolUse": [
      { "matcher": "write_file|edit_file|multi_edit", "command": "node hooks/after-edit.js" }
    ],
    "Stop": [
      { "command": "node hooks/require-test.js" }
    ]
  }
}
```

- 钩子从 stdin 收到 JSON 事件；`PreToolUse` 退出码 2 或输出 `{"decision":"deny","reason":"..."}` 会阻止工具。
- `Stop` 退出码 2 会拒绝结束长任务，编排器继续下一轮。
- 钩子超时或自身崩溃按 fail-closed 处理；每次执行追加到 `%APPDATA%/AICoder/hooks.log`。

## 静态体检

```powershell
npm run audit
npm run structure
npm test
```

- `audit`：语法、工具清单、设置覆盖、路径边界回归。
- `structure`：超大文件热点、循环依赖、`core -> renderer` 层边界违规、工具导出异常、渲染模块加载顺序与工厂导出。
- `test`：全量行为回归，包含 hooks、tool-catalog、orchestrator、auditor、IPC 契约。

## 0.3.43 变更

- 自动扩窗改为“先扩窗、后裁剪”：`runTurn` 不再在入口先截断超长用户消息，主循环最多连续扩 4 档，直到装得下或扩窗失败。
- 中英文分开估算 Token（中文 0.62 token/字，ASCII 1/3.6），修正中文被高估约 1.6 倍导致的无效扩窗与误截断。
- `fitMessages` 只在总成本仍超预算时截断；最后一条用户消息按完整预算保留。
- 台账验收命令回填到验收项；关闭任务时未失败计划项同步收口。
- P0 前台验收全部通过，记录见 `docs/P0-ACCEPTANCE-0.3.43.md`。

## 当前明确边界

- `video_generate` 不是视频扩散大模型：文生图/已有图 + 本地 TTS + ffmpeg 轻推镜头。
- 沙箱仍是工作区路径/命令过滤，不是容器隔离。
- `renderer/app.js` 已把浏览器、知识库、工作区、模型库、引擎、角色与推荐、媒体输入与生成、消息渲染、对话流程、设置表单、会话历史拆到 `renderer/modules/`；主进程已拆出会话、对话、工作区、知识库、媒体、对话框、系统壳层、界面面板 8 个 IPC 域。`core/agent.js` 的媒体簇已在 0.3.37 抽到 `core/agent-media.js`，设置面板已在 0.3.38 抽到 `renderer/panels/`，界面媒体输入已在 0.3.39 抽到 `renderer/modules/media-tools.js`，研究管线已在 0.3.40 拆为文本、数据源适配器、实时数据三块。
- 当前最大热点是 `renderer/styles.css`（约 62 KB）、`main.js`（约 60 KB）、`renderer/app.js`（约 56 KB）、`core/agent.js`（约 55 KB）、`core/model-advisor.js`（约 40 KB），`core/research.js` 已从约 63 KB 降到约 31 KB；项目仍没有超过 100 KB 的源文件。研究拆分后，新增搜索源只需改适配器，研究循环、引用校验和台账不需要跟着改。
- 免费在线图像通道有外部限流（每 45 秒 1 张），这不是本项目写死的性能上限。
- 代码执行与 APK 构建属于本机高风险操作，必须由设置显式开启。

