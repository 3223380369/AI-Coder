# 0.3.36 主进程对话 IPC 模块化

## 这次解决什么

`main.js` 在 0.3.35 之后仍有 84 KB / 1704 行，其中 `chat:send` 单个体就有约 400 行，混着检索、知识库、深度研究、长任务编排、附件识别、内存调度、流式回传和中止。它既不是窗口生命周期，也不是简单注册，继续留在入口文件会让主进程无法按域测试。

## 研究结论

- Electron 官方把 IPC 定义为按频道注册的请求/响应通道，主进程 handler 应只做输入校验和调用服务，不把业务分支堆在入口。<RichMediaReference>["https://www.electronjs.org/docs/latest/tutorial/ipc","https://www.electronjs.org/zh/docs/latest/api/ipc-main"]</RichMediaReference>
- 可维护的做法是按功能拆 IPC 模块，由主入口注入依赖并统一注册；每个模块只暴露自己的频道，避免入口文件继续膨胀。<RichMediaReference>["https://instagit.com/OpenWhispr/openwhispr/how-are-ipc-channels-registered-and-handled-in-the-main-process-of-openwhispr/","http://raw.githubusercontent.com/adelrodriguez/typedport/HEAD/docs/how-to/call-electron-main-over-ipc.md"]</RichMediaReference>
- 这次不引入第三方 DI 容器，沿用项目现有的“工厂函数 + 显式依赖”方式，减少运行时魔法，便于静态体检。

## 模块边界

新增 `main/ipc/chat.js`，导出 `registerChatIpc(deps)`，共 431 行 / 25.2 KB。

负责：

- `chat:send`：参数校验、系统时间、联网检索、知识库、深度研究、附件识别、重工具内存调度、上下文扩窗、普通智能体/编排器分支、来源校验、完成事件、最后一轮落盘。
- `chat:abort`：按请求 id 中止控制器。

不负责：

- 创建窗口、模型服务实例、引擎探测。
- 会话、工作区、知识库、媒体、对话框 IPC。

依赖由 `main.js` 注入：`store/path/fs/dialog`、`getWin/getChatSvc`、`startChat/ensureChat/ensureRerank/growChatContext/chatBase/embedBase`、`models/agent/research/deepResearch/kb/intent/contextPlan/orchestrator/auxModel`、`fetchText/tzFor/plainMath/kbRefs/dataDir`、`outsideWriteApproved/aborts`。

`aborts` 与 `outsideWriteApproved` 仍是主进程共享状态，模块只读取/增删，不复制一份。模型服务仍由 `main.js` 持有，聊天模块通过 `getChatSvc()` 读取当前实例，避免内存调度卸载/重载后拿到旧引用。

## 过程中发现的真实问题

第一次启动开发版时，`main.js` 直接 `require` 了模块对象，而 `chat.js` 导出的是 `{ registerChatIpc }`，导致启动时报“registerChatIpc is not a function”，窗口没有加载。改为解构导入后重新启动，真实对话恢复。这个问题不是静态检查能发现的，属于启动顺序与导出契约问题。

## 结果

- `main.js`：84 KB / 1704 行 → **59.9 KB / 1303 行**。
- `main/ipc/chat.js`：25.2 KB / 431 行。
- 主进程 IPC 域达到 7 个：会话、对话、工作区、知识库、媒体、对话框、系统壳层。
- 最大热点变为 `renderer/index.html` 82 KB、`core/agent.js` 70 KB、`renderer/app.js` 67 KB；仍无超过 100 KB 的源文件。

## 验证

- 新增 `test/chat-ipc.test.js`：断言 `chat:send` 与 `chat:abort` 注册、空请求拒绝、按 id 中止控制器；已加入全量测试链。
- 全量 **50** 个测试脚本通过；审计 277 个 JS 文件、276 个设置字段通过；IPC 契约仍为 102 个 handler、93 个调用、5 个事件。
- 开发版真实对话：新建会话后输入“只回复四个字：主进程通过”，本地 4B 返回“主进程通过”，无异常、无错误日志。
- 开发版中止：启动三千字生成后调用中止，返回 `{ error: "已停止生成" }`，界面恢复可发送状态。
- 打包版 `0.3.36`：版本 `v0.3.36`；引擎 2 卡、角色 13 格、方案 11 卡、模型目录 5 个；真实对话返回“主包通过”；中止返回“已停止生成”；零异常、零错误日志。
- 安装包：`dist/AI码匠-0.3.36-win-x64.exe`，389,916,241 字节，2026-12-18 19:22:58。
- 结构体检：111 个文件、10 个渲染模块、无循环依赖、无层边界违规、无工具导出异常。
