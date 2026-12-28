# 0.3.35 对话流程模块化

## 这次解决什么

`renderer/app.js` 在 0.3.34 之后仍有 83.3 KB / 1800 行，其中发送、停止、新会话、欢迎卡、运行状态和 `chat:event` 事件处理混在视图绑定里。它们不是渲染细节，而是“用户动作 → 会话状态 → 流事件 → 界面”的流程控制，继续留在主文件会让聊天状态机无法独立测试。

## 研究结论

- Application Controller 位于视图与领域之间，负责多步流程、状态转换和下一步动作，而不是把分支写进视图模板。<RichMediaReference>["https://wiki.eiakoji.me/articles/poeaa-part-3-web-presentation-distribution/","https://www.martinfowler.com/eaaDev/uiArchs.html"]</RichMediaReference>
- 流式回答应按消息维护明确状态；停止、重试、错误提示都读取同一份状态，而不是各自猜 DOM。<RichMediaReference>["https://atyantik.com/blog/building-reactive-ai-interfaces-with-svelte-streaming-state-ux-patterns/","https://getstream.io/chat/docs/sdk/react/ui-cookbooks/ai/streamed-answers-with-stop-button/","https://meta.koder.dev/specs/patterns/ai-agent-state-hooks/"]</RichMediaReference>
- 本项目不引入第三方状态机库，沿用现有的 `S.streaming`、`S.assistants`、`runState` 轻量结构；先把流程从视图文件里分离，保证行为不变，再谈更细的状态枚举。

## 模块边界

新增 `renderer/modules/chat-flow.js`，工厂 `createChatFlow`，共 366 行 / 17.6 KB。

负责：

- `send`：空输入保护、模型加载、附件与历史快照、用户消息落盘、运行状态。
- `newChat` / `clearChat` / `renderWelcome`：新会话、欢迎卡、快捷入口。
- `retryMessage`：重试最后一条用户消息。
- `runState` / `runReset` / `runAdd`：运行状态条与步骤台账。
- `handleEvent`：`delta`、`thinking`、`tool`、`research`、`done`、`error` 的统一分发，以及过程占位回退。

不负责：

- 滚动跟随、流式 RAF 调度、光标追加：仍留在 `app.js`，以 `scrollBottom`、`nearBottom`、`followStreamOn`、`scheduleStreamRender` 注入。
- 消息 DOM 和 Markdown：由 `chat-render.js` 注入。
- 会话侧栏刷新、附件渲染、输入框自适应：以回调注入。
- 远程引擎判断：以 `isRemoteActive` 回调注入，避免模块直接依赖引擎面板。

## 接入方式

`renderer/index.html` 在 `chat-render.js` 之后、`settings-form.js` 之前加载 `chat-flow.js`。

`app.js` 在 `ChatRender` 之后创建 `ChatFlow`，解构 `send/newChat/clearChat/renderWelcome/retryMessage/handleEvent`，并把 `handleEvent` 注册到 `api.on('chat:event')`。按钮、快捷入口、`sessions.js` 仍使用原来的函数名，调用点不变。

## 结果

- `renderer/app.js`：从 83.3 KB / 1800 行降到 **67.2 KB / 1464 行**。
- `renderer/modules/chat-flow.js`：17.6 KB / 366 行。
- 渲染模块：10 个；结构体检无循环依赖、无层边界违规、无加载契约异常。
- 最大热点变为 `main.js` 84 KB、`renderer/index.html` 82 KB、`core/agent.js` 70 KB；仍无超过 100 KB 的源文件。

## 验证

- `renderer-modules`：新增对话流程工厂契约、6 个导出、未知流事件安全忽略。
- 全量 49 个测试脚本通过；审计 276 个 JS 文件、276 个设置字段通过；IPC 契约 102 个 handler、93 个调用、5 个事件。
- 开发版前台：`ChatFlow` 6 个方法；`delta` 显示“第一段”并带光标；`done` 渲染 Markdown；未知 id 不抛错；过程占位“正在读取命中页正文”不会覆盖已显示正文。
- 开发版真实对话：输入“只回复四个字：迁移成功”，本地 4B 返回“迁移成功”，消息数 2，无异常、无错误日志。
- `newChat` 真实创建会话并回到欢迎页；空输入发送直接返回。
- 打包版 `0.3.35`：版本 `v0.3.35`，`ChatFlow` 6 个方法；流式“打包版第一段”带光标，完成态 Markdown 正常；`newChat` 创建新会话；本地 4B 真实返回“打包通过”；引擎 2 卡、角色 13 格、方案 11 卡、模型目录 5 个；零异常、零错误日志。
- 安装包：`dist/AI码匠-0.3.35-win-x64.exe`，389,925,931 字节，2026-12-18 18:56:37。
