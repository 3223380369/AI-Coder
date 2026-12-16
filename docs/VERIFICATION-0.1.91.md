# 0.1.91 真实验证记录

验证时间：2026-12-16，本机 Windows 11 / 12 核 / 15.9GB 内存 / 无 GPU。
所有结论均来自本机真实进程与真实 HTTP 请求，不是单测桩。

## 1. 第三方 MCP 客户端（官方 SDK）

- 客户端：`@modelcontextprotocol/client@2.4.0`，独立进程，stdio 连接 `D:\codeagent\pc\scripts\mcp-server.js`。
- `tools/list` 返回：`deep_research`。
- `tools/call` 参数：`depth=1, max_sources=1, critic_rounds=0, kb_results=0`。
- 结果：`isError=false`，耗时 `138871 ms`，返回完整 Markdown 研究报告与 JSON 文件。
- 说明：官方 MCP Inspector CLI 的 `tools/call` 默认 60 秒超时，长研究任务会被截断；这是客户端超时，不是服务端失败。第三方 SDK 客户端把超时设为 600 秒后成功。

复现：

```powershell
$env:PATH='C:\Windows\System32;D:\codeagent\pc\runtime\node;'+$env:PATH
node D:\codeagent\tmp\mcp-thirdparty-client.mjs
```

## 2. 真实重排服务

- 服务：`runtime\llama\llama-server.exe`
- 启动参数：`--rerank --pooling rank -c 4096 -b 2048 -ub 2048 -t 12`
- 正确权重：`D:\codeagent\dl\Qwen3-Reranker-0.6B-causal.Q8_0.gguf`（来自 `zhiqian99/Qwen3-Reranker-0.6B-GGUF-llama_cpp`，带 yes/no 分类头）
- 请求：

```json
{"query":"llama.cpp 怎么在 Windows 上编译","documents":["llama.cpp Windows CMake 编译教程，使用 MSVC 或 Clang。","今天天气不错，适合出门散步。","如何在 Linux 上安装显卡驱动"]}
```

- 响应：`index=0` 得分 `0.9998673796653748`；`index=2` 得分 `0.00011366906255716458`；`index=1` 得分 `2.9299018933670595e-05`。排序正确。

### 错误权重对照

`mradermacher/Qwen3-Reranker-0.6B-GGUF` 的 Q8_0 能启动、`/health` 为 ok，但同一请求返回：

```json
{"results":[{"index":1,"relevance_score":1.2046220376760175e-07},{"index":0,"relevance_score":3.2574501429571967e-10},{"index":2,"relevance_score":2.3294113860039545e-10}]}
```

三个分数都接近 0，且不相关文档排第一。原因是该转换丢了分类头；0.1.91 已把默认推荐链接替换为带分类头的仓库，并加回归测试锁死。

### 应用链路

`research.collect` 配置 `rerankUrl=http://127.0.0.1:18087/v1/rerank` 后真实调用重排，返回条目分数为 `111.68 / 111.58 / 111.48 ...`（重排分 ×100 + 规则分），服务端日志出现 16 个并发 rerank task，证明不是只测了独立 curl。

## 3. 真实 SearXNG

- 来源：GitHub `searxng/searxng` master 源码，Python 3.12 虚拟环境。
- Windows 兼容：SearXNG 的 `valkeydb.py` 导入 `pwd`，Windows 没有该模块；本次在源码根加最小 `pwd.py` 桩后启动（仅验证用，不进入交付包）。
- 配置：`127.0.0.1:8088`、`formats: html + json`、`limiter: false`，启用可用的 `360search`，禁用超时的 `duckduckgo / google cse / google`。
- 直接请求：`GET /search?q=llama.cpp&format=json&categories=general` → HTTP 200，`results=7`，`unresponsive_engines=[]`。
- 应用适配器：设置 `searxngUrl=http://127.0.0.1:8088`，`research.collect` 返回 `searxng ok=true count=6 ms=535`，最终 5 条来源。
- 抓取失败记录：`cloud.tencent.com`、`blog.csdn.net`（HTTP 521）。这属于目标站点反爬/网络问题，应用按既有回退保留搜索结果，不伪造正文。

## 4. 模型下载链接

逐个 `HEAD` 校验，以下均 200：

- `unsloth/Qwen3.5-9B-GGUF` 的 Q4_K_M、Q8_0、mmproj-F16
- `unsloth/Qwen3.6-27B-GGUF` Q8_0
- `unsloth/Qwen3-Coder-Next-GGUF` Q4_K_M
- `unsloth/Qwen3.5-397B-A17B-GGUF`、`unsloth/Qwen3-Coder-480B-A35B-Instruct-GGUF`、`unsloth/Kimi-K2.5-GGUF`
- `Qwen/Qwen3-Embedding-0.6B/4B/8B-GGUF` 直链
- `mradermacher/Qwen3-Reranker-4B-GGUF` 直链（可用，但分类头仍建议用带 `-llama_cpp` 的转换）
- `zhiqian99/Qwen3-Reranker-0.6B-GGUF-llama_cpp` Q8_0
- `ebasking/Qwen3-Reranker-8B-GGUF-llama_cpp` Q8_0
- `Qwen/Qwen-Image-2.1`、`Wan-AI/Wan2.2-T2V-A14B`、`Lightricks/LTX-2.3`

失败并已修复：

- `Qwen/Qwen3-Reranker-0.6B-GGUF` → 401，已移除。
- 所有 `huggingface.co` 直链 → 本机超时，已统一改为 `hf-mirror.com`。

## 5. 干净路径/工具链

- `test/toolchain.test.js` 在随机临时目录内构造 `tools/jdk/jdk-17`、`sdk/build-tools/35.0.0`、`platform-tools/adb`、`local.properties`、`gradlew.bat`，不依赖任何本机固定盘符，自动发现并注入 `JAVA_HOME / ANDROID_HOME / ANDROID_SDK_ROOT / PATH / GRADLE_USER_HOME`。
- 缺失 JDK/SDK 时返回明确 warnings，不抛异常、不猜路径。
- 结论：路径解析是动态的；但“另一台全新 Windows 机器”本次没有第二台物理机可测，因此只做了同机临时目录的干净环境模拟，不把它冒充成真机迁移验证。

## 6. 前台深度研究（0.1.91）

- 在 0.1.91 窗口内新建对话，输入“深度研究：llama.cpp 在 Windows 上编译需要哪些工具？只回答两句话，并带来源引用。”，点击发送。
- 界面真实显示：模型加载 → `deep_research · 执行中` → planner 3 个子问题 → 3 个 reader 各 6 条来源 → 证据汇总 6 条 → critic 1 轮 → 生成报告 → `✓ 引用已核验` → 完成。
- 耗时 464 秒，报告文件：`C:\Users\Administrator\AppData\Roaming\AICoder\research\20261216092548-深度研究-llama-cpp-在-Windows-上编译需要哪些工具-只回答两句.md`。
- 结论正文真实存在（会话 JSON 中保存），但内容为“现有 6 条证据不足，无法完成”，属于模型对证据质量的诚实判断；本次没有伪造结论。
- 同时发现 UI 问题：长研究完成后自动贴底，只显示轨迹和来源，结论在视口上方，看起来像没有回答。0.1.92 已修复：长回答完成时回到回答开头，短回答仍贴底，用户手动上翻不会被强制拉回。0.1.93 进一步覆盖“重新打开历史长会话”，打开即显示结论开头。

## 7. 未完成/环境限制

- Docker / WSL 容器隔离：本机均未安装，未实现，也未在 UI 假装可用。
- APK 与 PC 功能对齐：尚未完成，最新 APK 仍是旧版本。
- 手机文件夹 GGUF 扫描：用户此前明确说“先不管手机链接”，本次未做。
