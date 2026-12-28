# 0.1.16 性能与设置迁移补充

- 旧配置 `threads=8 / ctx=16384 / gpuLayers=0` 首次加载时迁移为 `threads=0 / gpuLayers=-1`，`ctx` 保留 16384。
- 本机 i5-11400F（6 物理核/12 逻辑线程）实测：6 线程约 47 秒，8 线程约 18 秒，12 线程约 47 秒；`threads=0` 自动取物理核+2=8。
- Qwen3.5 关闭深度思考时加载预闭合 `</think>` 模板：简单问答 47 秒 → 3.98 秒，生成 token 205 → 6；工具链冷启动 52 秒、缓存后 13.4 秒，读文件内容正确。
- 检索页 UI 去掉 `max=10/30`，单条消息占比后端上限放宽到 1。

# 0.1.15 结构审查记录

## 结构

- 新增 `core/settings-schema.js`：默认系统提示、黑名单、全部可持久化设置的单一来源。`core/store.js` 不再维护重复 DEFAULTS。
- 新增 `docs/SETTINGS.md`：按模型、生成、工具、执行媒体、检索、数据接口分类，标明默认值和生效点。
- `scripts/audit.js` 新增两类回归：
  - DEFAULTS 中每个非内部字段必须被 `collectSettings()` 收集；
  - `app.js` 里每个 `$('#id')` 必须在 `index.html` 存在。
- 工具逐步改用 `ctx.settings` 动态边界，避免每个工具自己写死。

## 这轮去掉的硬编码

| 位置 | 原来 | 现在 |
|---|---|---|
| `models.waitHealth` | 固定 10 分钟 | `modelLoadTimeoutSec` |
| `models.stop` | 固定 5 秒 | `modelStopTimeoutSec` |
| `apk_build` | 最长 3600 秒 | 设置/参数原值 |
| `toolbox` | 30 个工具、单文件 2MB | `toolPackMaxFiles` / `toolPackMaxMb` |
| `image_generate` | 边长 2048、4 张、150 步 | `imageMaxSide` / `imageMaxCount` / `imageMaxSteps` |
| `video_generate` | 3840×2160、60fps、60 秒、6 画面 | `videoMax*` |
| `video_compose` | 同上 | `videoMax*` |
| `deep_research` | 5 子问题、10 来源、固定预算 | `deepResearchDepth` / `deepResearchSources` / `ctx×2` |
| `agent` | 工具输出 0 被抬到至少 2000 | `toolOutputCap=0` 真正不截断 |
| `deep_research` UI | 0 被 `||5` 改回 5 | 0 保留为不限 |
| `video_generate` | 分镜提示固定 2-6 | 跟随 `count` |
| `remoteChat` / `agent` | 远程通道绕过工具循环，`/v1` 基址会拼成 `/v1/v1/...` | 本地/远程统一走智能体循环；统一端点规范化；远程 Key 透传 |
| `agent` 工具 schema | 每轮固定灌入 30 个完整 schema，4B 模型 prompt 达 6.6k tokens、CPU 首字 140 秒 | `toolSchemaLimit=6`（UI 可调，0=全部）；工具说明默认截 120 字，完整说明/全部 schema 可由用户放开 |
| `models` 思考开关 | 只靠请求 `chat_template_kwargs`，Qwen3.5 模板忽略，200 token 全花在 reasoning、正文为空 | 启动 llama-server 时注入 `--reasoning-budget`；深度思考关闭强制 0，开启时用 UI 预算（-1=不限） |
| `store.readFile` | 固定 32MB | `readCapMb`（0=不限） |
| 备份工作区 | 固定 400MB | `backupWorkspaceCapMb`（0=不限） |
| `code_outline` | 最多 500 文件 | `codeMaxFiles`（0=不限） |

## 保留的安全阈值（不是性能上限）

- 备份导入单条目 64MB、整包 2GB，防 zip 炸弹。
- 视频抽帧 200 帧，避免一次写爆磁盘。
- 本地 API 默认 `0.0.0.0`，这是原有默认；现在监听地址可在 UI 改，并建议设 Token。
- 模型 GGUF 元数据读取 64MB 头部，Qwen 词表需要；没有限制模型本身大小。

## 回归

- `npm run audit`：164 个 JS 文件、24 个工具、88 个设置字段，UI 收集与 id 引用通过。
- 设置保存/重载：用真实控件修改 24 个字段后落盘，重启读取一致；其中 `readCapMb=1` 读取 2MB 文件被拒，改 3MB 后成功。
- 模型加载/停止超时、图片/视频边界、远程通道、本地 API 启停均已真实启动验证。
- 本地 4B Q8_0、ctx=16384、8 线程：简单问答约 20.7 秒。
- 同一构建单次 `read_file` 工具调用端到端约 82.8 秒，正确读到 `tmp/mock-remote.log` 第一行。
- 远程 mock：`/v1/chat/completions`、Bearer Key、模型名、6 个原生 schema 均正确；远程与本地同一 agent 循环。

## 已知限制

- Qwen3.5 4B 在 CPU 上仍无法做到“零思考 token”：`--reasoning-budget 0` 下仍可能产生极少量内部思考，但正文不再为空。
- 完整工具链耗时仍受 prompt 处理和 CPU 生成速度限制；可通过 `toolSchemaLimit`、更小工具集、远程模型或更强硬件进一步缩短。
