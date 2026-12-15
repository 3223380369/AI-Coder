# AI 码匠 · 电脑版架构

## 目录职责

```
pc/
  main.js             Electron 主进程：窗口、IPC、模型服务、本地 API、调试口
  preload.js          只暴露 window.api.invoke / on / off 的白名单桥
  core/
    settings-schema.js 全部设置默认值与默认系统提示的单一来源
    store.js          设置、工作区、会话、回收站、路径边界
    models.js         GGUF 元数据、模型扫描、llama-server 生命周期
    agent.js          对话循环、上下文预算、工具调用、空回答兜底
    research.js       多来源检索、正文抽取、来源校验
    kb.js             本地知识库与向量检索
    media.js          TTS、ASR、ffmpeg 合成/抽帧/探测
    runner.js         受限命令执行与 Node 片段执行
    toolbox.js        内置/用户工具的动态加载与清单同步
  tools/              24 个可被模型调用的工具，每个导出 name/description/parameters/run
  renderer/           无 Node 权限的界面：index.html + app.js + styles.css
  assets/             Monaco、图标、广告规则
  runtime/            llama-server、ffmpeg、ASR（不入库，按需下载/随包）
  scripts/audit.js    静态体检：语法、工具清单、设置覆盖、路径边界回归
  docs/               架构、设置分类与审计记录
```

## 一次对话的路径

1. Renderer 发 `chat:send`，主进程先做检索/知识库（可选），再交给 `core/agent.runTurn`。
2. `agent` 组装 system + 历史 + 当前消息，按 `ctx/promptReserve/contextFill` 裁剪。
3. 有原生 `tool_calls` 时优先走标准通道；否则兼容一行 JSON / 块格式。
4. 每个工具结果回到消息栈，最多 `agentSteps` 轮；最后一轮强制 `tool_choice=none`。
5. 正文为空时关闭思考、用 `minAnswerTokens` 重试一次；结果经 `cleanPlaceholder` 后回传。

## 工具契约

- 每个模块导出 `{ name, description, parameters, run }`，`parameters` 用 OpenAI function schema。
- 工具只能通过 `ctx.workspace` 访问工作区；写文件走 `store.writeFile` 的 `safeJoin`。
- 高危能力默认关闭：`run_code` 要设置 `allowCodeExec`；`code_task` 默认不写盘。

## 数据与边界

- 设置：`%APPDATA%/AICoder/settings.json`；会话：同目录 `sessions/`；回收站：`sessions/trash/`。
- 工作区：设置里的目录；未设置时用 `%APPDATA%/AICoder/workspace`。
- 所有用户提供的相对路径必须落在工作区根内；Windows 比较按大小写不敏感处理。

## 静态体检

```powershell
npm run audit
```

会检查全部 JS 语法、工具注册数量和重名、`guardCommand` 与 `download_file` 的工作区边界回归。发布前至少跑一次。

## 当前明确边界

- `video_generate` 不是视频扩散大模型：文生图/已有图 + 本地 TTS + ffmpeg 轻推镜头。
- 免费在线图像通道有外部限流（每 45 秒 1 张），这不是本项目写死的性能上限。
- 代码执行与 APK 构建属于本机高风险操作，必须由设置显式开启。
