# Harness 研究记录（2026-12-18）

## 研究范围与来源

本轮不是让项目里的模型代查，而是直接检索并读取了以下资料：

- arXiv 2609.00006《Harness Engineering: Anatomy, Architecture, and Evolution of Coding Agents》：对 Claude Code、Codex CLI、Gemini CLI、Mistral Vibe、OpenHands、Aider、Mini-SWE-Agent、Hermes、Pi、OpenCode、OpenClaw 共 11 个生产级 harness 的源码解剖，另含 Omnigent 元 harness。
- DeepSeek Harness 官方文档：Web UI、工作区、权限审批、插件开发、Python SDK、会话控制。
- 腾讯云 CodeBuddy Hooks 文档、VS Code Copilot Hooks 文档、AWS Amazon Q Developer CLI hooks 文档：用于核对 `PreToolUse` / `PostToolUse` / `Stop` 的实际语义。

## 关键结论

### 1. 七个标准子系统

论文把 harness 拆成七个必须表态的子系统：

1. Agent loop：推理与行动交替，负责停止条件和失败恢复。
2. LLM integration：模型协议、prompt 组装、缓存、思考、路由。
3. Tools & actions：工具定义与执行，文件编辑是核心。
4. Memory & context：上下文窗口治理、跨轮/跨会话记忆。
5. Safety & permissions：允许、询问、禁止、隔离执行。
6. Orchestration：子智能体生成与协调。
7. Extensibility：配置、hooks、skills、plugins、MCP。

### 2. 29 个反复出现的设计模式

与本项目最相关的：

- Event Sourcing：动作与观察追加到持久事件日志。
- Policy-as-Code：安全规则写成可执行配置，而不是提示词建议。
- Deferred Loading：工具/技能超过一定数量后按需加载。
- Stuck Detection：识别重复行为并中断。
- Context Forking：子智能体继承裁剪后的上下文。
- Outer Verification Loop：在回合之外用独立 judge/guard 验证完成。
- Session-Tree Version Control：追加式会话树，可 fork / rewind。
- Client/Server Harness：内核带 API server，TUI/IDE/CI 都只是客户端。

### 3. 两个反直觉事实

- 11 个系统、约四百万行代码里，没有一个运行时引入 LangChain/LangGraph/AutoGen 这类通用 agent 框架。
- 没有一个系统用向量嵌入做代码检索；主流是 ripgrep、glob、tree-sitter 和 Markdown 上下文文件。

### 4. Hooks 已成为事实标准

Claude Code、Codex、CodeBuddy、VS Code Copilot、Amazon Q 都提供同一组生命周期事件：

- `PreToolUse`：工具执行前，可 allow / deny / ask，退出码 2 阻止。
- `PostToolUse`：工具成功后，可注入上下文、记录审计。
- `Stop`：准备结束回答前，可拒绝结束并强制继续。

关键语义是“确定性”：规则写在配置里，每次都会执行，而不是靠模型自觉。超时或输出畸形时，安全路径应 fail-closed。

### 5. 对本项目的取舍

本项目的长任务已经有研究、计划、台账、管理者/执行者/审计者和完成门，但缺少“每次工具调用都必然经过的确定性策略层”。因此本轮不复制整个 harness，只落地一个最小但真实的能力：**本地生命周期钩子**。

## 本轮代码升级

- 新增 `core/hooks.js`：读取工作区 `hooks.json`，支持 `PreToolUse`、`PostToolUse`、`Stop`，支持 matcher、超时、退出码 2 阻止、JSON 决策、fail-closed、追加式 `hooks.log`。
- 修改 `core/toolbox.js`：所有工具调用统一经过前置钩子和后置钩子；前置拒绝时不执行工具。
- 修改 `core/orchestrator.js`：审计通过后还要过 `Stop` 钩子，钩子拒绝则判未闭环，不能谎报完成。
- 新增 `test/hooks.test.js`：覆盖拒绝、放行、matcher 不匹配、后置钩子、Stop 拒绝、配置损坏 fail-closed。
- `npm test` 全量 46 个测试脚本通过。

## 尚未落地

- 容器级隔离执行（当前仍是工作区级路径/命令过滤）。
- SKILL.md 技能包清单、依赖、危险标记、导入导出。
- 事件溯源与会话树（当前是任务台账 + 轨迹，不是完整事件日志）。
- 通用 MCP 审批与项目允许列表。
- 上下文压缩的增量摘要与溢出回退。

这些按优先级排在钩子之后，不在本轮冒充完成。
