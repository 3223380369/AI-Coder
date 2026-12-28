# AI 码匠 0.1.90 真实长任务验证报告

日期：2026-12-16
产物：`D:\codeagent\pc\dist\AI码匠-0.1.90-win-x64.exe`（323.40MB）
提交：GitHub `941729b`，远程 `package.json` 版本已校验为 `0.1.90`

## 一、C 盘清理

- 清理前可用约 15GB；清理 `%TEMP%` 中 NSIS 遗留包与旧解包目录后恢复到 **29.28GB**。
- 后续 0.1.87—0.1.90 四次构建占用空间，当前 C 盘可用 **21.93GB**（仍比清理前多约 6.9GB）。
- D 盘旧 EXE 已只保留 0.1.90 两个硬链接文件；当前 D 盘可用 **97.48GB**。

## 二、真实前台长任务

在 0.1.89 前台界面真实执行，工作区 `D:/codeagent/tmp/longtask-ws`，台账 `tmxptmhlv18abcc`：

- 台账状态：`done`，关闭时间 2026-12-16 16:03（本地）。
- 验收：A1、A2、A3 全部 `verified`，3/3。
- 检查点：状态快照 6 个（含每次验收自动记录的那一条）；事件链 8 条（start / 3 checkpoint / 3 verify / close 的完整哈希链）。
- 真实改动：`src/math.js` 修复 `add`，新增 `sub`、`div`（除 0 抛 `divide by zero`），保留 `mul`。
- 构建产物 `dist/result.txt`：`add=5`、`sub=3`、`div=3`、`mul=12`。

三条验收的真实命令与输出哈希：

| 验收 | 命令 | 退出码 | 输出 SHA-256 前缀 |
| --- | --- | --- | --- |
| A1 | `npm run test` | 0 | `6248ffc913d0` |
| A2 | `npm run build` | 0 | `6cd525c11ff8` |
| A3 | `node -e "const m=require('./src/math'); if(m.add(2,3)!==5||m.sub(5,2)!==3||m.div(6,2)!==3) process.exit(1)"` | 0 | `85abf0d389b7` |

证据文件：

- `D:\codeagent\tmp\longtask-ledger-0189\tmxptmhlv18abcc\state.json`
- `D:\codeagent\tmp\longtask-ledger-0189\tmxptmhlv18abcc\events.jsonl`

## 三、这次真实运行暴露并修复的问题

1. **正文导语导致工具循环提前结束**：模型先输出“我先看一下目录”，再给出原生 `tool_calls`，旧逻辑把导语当成最终答案直接结束。0.1.87 改为执行工具后清空导语并继续。
2. **“不要编造命令结果”被误判成“只要工具原始输出”**：`directToolResult` 的正则包含“不要编造”，长任务在第一次工具后就被强制收尾。0.1.88 删掉该泛化匹配，只认“只要工具结果 / 把原文贴出来 / 直接返回输出”。
3. **`acceptance` 写成一段文字时建账失败**：0.1.89 按换行、分号、`A1/A2` 前缀拆成独立验收项。
4. **`verify` 的 `task` 写成未识别的 `run` 时反复失败**：0.1.90 在任务名不是 test/build/lint/typecheck/install 时，自动回退到验收项建账时绑定的真实命令，按 `custom` 执行；显式 test/build 仍保留绑定命令校验，不能用 test 冒充 build。

本次 0.1.89 运行中 A3 首次因 `task=run` 失败，人工提示改用 `custom` 后通过；0.1.90 已把这一步做成自动兜底，并用 `test/task-ledger.test.js` 锁定。

## 四、自动化回归

- `test/agent-tool-loop.test.js`：本地 SSE 桩返回“正文 + 原生 tool_calls”，断言必须发生第二次模型请求、真实执行 `list_dir`、最终答案来自工具执行之后；同时断言“不要编造命令结果”不会触发原始输出模式。
- `test/task-ledger.test.js`：一段文字 `acceptance` 必须拆成 2 条；`task: run` 时用验收项绑定命令兜底并 verified。
- 全量 `npm test`：通过（含 IPC 契约 85 handler / 77 调用 / 4 事件）。
- `npm run audit`：40 个工具、196 个设置项，无语法、工具清单或路径边界问题。

## 五、当前剩余验证项

1. MCP 接第三方客户端（Claude Desktop 等）。
2. 模型下载链接逐个校验。
3. 真实 SearXNG 实例。
4. 真实 Reranker 服务。
5. 干净新电脑/新用户路径与工具链检测。
6. Docker/WSL 容器隔离（本机无 Docker/WSL）。
7. APK 与 PC 0.1.90 功能对齐并真机回归。
8. 手机目录 GGUF 模型扫描。
