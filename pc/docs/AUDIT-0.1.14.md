# 0.1.12–0.1.14 代码审查记录

## 修掉的逻辑/安全问题

| 位置 | 问题 | 影响 | 处理 |
|---|---|---|---|
| `core/models.js` | `waitHealth` 在推理进程已退出时仍轮询 10 分钟 | 模型配置错或显存不足时，用户要等很久才看到错误 | 传入 `aborted` 回调，进程退出立即抛错 |
| `core/models.js` | `stop()` 发 taskkill 后立即返回 | 快速重启会与旧进程抢内存/端口 | 等进程 `exit` 或最多 5 秒，再启动新实例 |
| `core/models.js` | 推荐线程固定上限 8 | 12 核机器被压到 8 线程 | 改用实际核心数；用户设置仍优先 |
| `core/runner.js` | `guardCommand` 用 `startsWith(root)` 判断边界 | `C:\ws-evil` 可绕过 `C:\ws` 限制 | 改为精确目录边界，Windows 大小写不敏感 |
| `core/runner.js` | `runCommand` 超时被 `Math.min(...,120000)` 硬顶 | 设置里的长构建/长任务不生效 | 移除硬顶，按调用方/设置执行 |
| `tools/download_file.js` | 同样的相似前缀边界漏洞 | 可写到工作区外的相邻目录 | 精确边界 + 大小写处理 |
| `core/agent.js` | 工具结果回填固定 `slice(0,6000)` | 大代码/检索结果被静默截断，模型看不到完整证据 | 改按 `toolOutputCap`，上下文仍由 `fitMessages` 兜底 |
| `tools/video_generate.js` | 只给 `images` 没给 `prompt` 时返回“输入为空” | 已有图片合成视频的合法用法失败 | 把 `images` 纳入输入检查 |
| `core/store.js` | 目录树每层固定 500 项 | 大工程目录看不全，且与设置不一致 | 改读 `listCap` |
| `tools/run_code.js` | 超时硬顶 600 秒 | 长任务被提前杀 | 改由 `max_seconds` / `codeTimeoutSec` 控制 |
| `core/agent.js` | 空回答重试预算可能高于用户 `maxTokens` | `maxTokens=64` 时重试仍按 768 生成，反而更慢 | 重试取 `min(minAnswerTokens, maxTokens)` |
| `main.js` | 检索总预算硬顶 60000、资料块硬顶 16000 | 长上下文下仍被截断 | 总预算按 `ctx×2`，资料块按 `ctx*0.85` |
| `renderer` | 每路翻页上限写死 3 页 | 用户不能扩大检索范围 | 上限 10，并新增「最多抓取页」 |
| `core/store.js` | `safeJoin` 大小写敏感 | Windows 合法路径可能被误拦 | 大小写不敏感比较 |
| `main.js` | `chat:send` 不校验 `text` | 空载荷被送进模型，返回 400 | 缺 text/附件直接报错 |
| `main.js` | 并发请求各启动一次模型 | 双进程抢端口/内存 | `ensureChat` 并发锁 |
| `main.js` | 本地 API 监听失败仍留句柄 | 下次误报已启动 | 失败清空句柄 |
| `main.js` | 嵌入模型 ctx/batch 写死 | 长文档嵌入被截断 | 改为 `embedCtx`/`embedBatch` 设置 |

## 结构整理

- 新增 `scripts/audit.js`，提供可重复的静态体检。
- 新增 `docs/ARCHITECTURE.md`，说明主进程、核心模块、工具、渲染层的职责边界。
- 工具仍保持 `tools/*.js` 单文件契约，新增工具不需要改主进程。

## 回归

- `npm run audit`：163 个 JS 语法通过、24 个工具注册、路径边界回归通过。
- 视频链路：1280×720 / 6.42 秒 / H.264 + AAC 通过（0.1.11 实跑）。
- 子智能体链路：planner→coder→reviewer 模拟模型跑通，reviewer `needs_fix` 时写入被拦截。

## 未覆盖

- 真实 4B 模型在纯 CPU 下跑完整 `code_task` 仍未做长时间端到端计时；这是硬件速度问题，不是链路未接通。
- GitHub 推送仍需本机凭据；本次只同步了本地 `repo-sync`。
