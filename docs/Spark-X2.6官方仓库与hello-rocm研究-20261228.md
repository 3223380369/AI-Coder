# Spark-X2.6（官方）+ hello-rocm 事实核查报告

核查时间：2026-12-29（UTC+8）
取证方式：GitHub API 实取仓库元数据与全树；README / FAQ / Wiki 原文下载后逐行读；我方二进制用字符串抽取。**下文"事实"均标注来源文件与行号；凡我没取到的，一律写"未验证"，不做推断替代。**

---

## 0. 先更正上一版报告里的错误（我自己的）

| 上一版说过 | 实际情况 | 判定 |
|---|---|---|
| "思考档位是 Think 开/关 + Low/High 两档" | README L34 原文：**three configurable thinking levels—none, low, high**。两档只是 LM Studio 界面上能看到的样子 | **错，已改正为三档** |
| "同尺寸 agent 基准严格通过 50.0%，高于 Qwen3.5-4B 的 41.3%" | 该数字在 README（18,584 B）、FAQ（27,636 B）、Mobile-Apps（29,422 B）、4B 评测 SVG（51,427 B）里**全部检索不到**（`50.0` / `41.3` 零命中） | **无来源，撤回**；且此串已被写进 APK 目录文案，代码已同步改掉 |
| "hello-rocm 与本项目无关" | 该仓 450 个 blob、180 篇 md、7 个 notebook，含 MiniCPM-V 4.6 与 MiniCPM-o 4.5 的 llama.cpp 部署法 | **结论下早了，已重写** |

---

## 1. 仓库规模事实（API 实取，可复现）

### XHToken/Spark-X2.6
- `default_branch = X2.6`（**不是 main**），`stargazers_count = 973`。
- 分支 `X2.6` 全树：**13 个条目，`truncated=false`**，其中 blob 11 个：
  `README.md 18,584` / `LICENSE 11,345` / `FAQ.md 2,309` / `SECURITY.md 543` / `CODE_OF_CONDUCT.md 439` / `.gitignore 14` + `assets/` 下 5 张 SVG + 1 张 png。
- **仓库内零训练代码、零推理代码**。可复用的只有"接入命令 + 参数 + FAQ 结论"。

### datawhalechina/hello-rocm
- `default_branch = master`，`stargazers_count = 212`，`size ≈ 143,811 KB`，`license = MIT`。
- 全树 592 条目 / 450 blob，`truncated=false`；后缀：`.png 188`、`.md 180`、`.py 22`、`.json 12`、`.sh 7`、`.ipynb 7`、`.cpp 6`、`.jpg 5`。
- `docs/zh` 六章：`00-environment`、`01-deploy`、`02-fine-tune`、`03-infra`、`04-references`、`05-amd-yes`，另有 `learning/`、`cloud/`。

---

## 2. Spark 官方给的可执行事实（逐条带出处）

| # | 事实（原文口径） | 出处 |
|---|---|---|
| F1 | 架构与 Spark-X2.5 **完全相同**，能力提升来自后训练（"retains exactly the same architecture as Spark-X2.5"） | README L30 |
| F2 | 思考档位 **none / low / high 三档** | README L34 |
| F3 | 发布记录：**llama.cpp b10829** 加入 `Spark2_5ForCausalLM` 原生架构支持 | README L39 |
| F4 | llama.cpp 小节注记：原生 `spark2_5` 需 **b10828 或更新** | README L423 |
| F5 | F3 与 F4 的 build 号不一致（b10829 vs b10828）——官方文档自身口径不齐，**以"≥b10829"为安全线** | 我的比对，非官方结论 |
| F6 | 官方采样默认：`temperature=1.0, top_p=0.95, top_k=0`；SGLang 客户端另有 `repetition_penalty=1, presence_penalty=0, frequency_penalty=0` | README L116-118、L229-234 |
| F7 | 思考开关走 chat template：`enable_thinking=True`；关闭用 `chat_template_kwargs: {"enable_thinking": false}` | README L108、L215 |
| F8 | 工具调用解析器名 `spark25`，推理段解析器 `qwen3` | README L170-171 |
| F9 | LM Studio 装 `sparkllm/spark-x2.6-4b-reasoning` 才有 Low/High；直接开基础 GGUF 只显示开关 | README L461-463 |
| F10 | 端侧效率主张：4B 与 Qwen3.5-4B、Gemma-E4B 同档或更好；1.7B 短上下文解码吞吐在其评测集合中领先 | README L75、L81 |
| F11 | 官方自有优化分支 `XHToken/llama.cpp`（fork，default=master，20 星，408,217 KB） | API 实取 |
| F12 | 许可证 **Apache 2.0** | README L489 |
| F13 | DSpark 是 **624M BF16 草稿模型**，配目标模型做投机解码；公布平均加速 RTX 4090/llama.cpp **2.14×**、M5 Pro/MLX **2.50×** | Wiki FAQ「DSpark 配置与加速」 |
| F14 | 结构化提取踩坑实据：thinking 会吃光生成预算（`done_reason="length"`、`message.content` 为空）；关思考后同一任务 98 秒 → 37.8 秒 | Wiki FAQ「Spark-X2.6-4B 结构化提取」 |
| F15 | Ollama 关思考的字段是请求体顶层 `"think": false`；llama-server 走 `chat_template_kwargs` | Wiki FAQ 同上 |
| F16 | PocketPal 把 Spark-X2.6 设为默认模型（2026-11-05 官宣）；其 pinned 规则里 4B Q4_K_M ≈ 2.6 GB、1.7B ≈ 1.1 GB；80 条事实/399 变体的联网评测得分 4B **0.89**、1.7B **0.87**（官方注明：同权重在工作站跑、关推理、Brave 搜索、五轮上限，置信区间重叠，**不是**手机延迟/耗电测量） | Wiki「Mobile-Apps」 |
| F17 | 手机端已有 10 个公开接入案例（TokenSpark 官方 demo 仍标 X2.5、PocketPal、LlamaPal、Local-LLM、微玄等），官方声明**这些 App 未由其独立安装测试** | Wiki「Mobile-Apps」 |

---

## 3. 与我方（AI 码匠）的差距——只列有证据的

| 维度 | 官方事实 | 我方现状（可复核） | 差距性质 |
|---|---|---|---|
| 引擎架构 | 需 `spark2_5`（F3/F4） | `libllama.so` 字符串里存在 `spark2_5`（`scan.py` 实抽） | 架构名在，**版本号无法自证**（.so 无 `b1xxxx` 串）→ 只能真跑 |
| 思考控制 | 三档 none/low/high（F2），走 `enable_thinking`（F7） | 只有开/关 | 真实缺口 |
| 采样默认 | temp 1.0 / top_p 0.95 / top_k 0（F6） | 我方跑 Spark 时未按官方默认对齐 | 真实缺口 |
| 生成预算 | 开思考易吃光预算、正文为空（F14） | 我方无"思考预算/正文空"判别 | 真实缺口 |
| 投机解码 | DSpark 624M 草稿（F13） | 我方不支持 draft model | 能力缺口，工程量大 |
| 目录文案 | 官方只称"对标 9B 级"（F10 口径） | 曾写入"50.0%/41.3%"假数字 | **已删改** |

---

## 4. hello-rocm 到底能不能用

- **后端不可用**：ROCm 7 是 AMD 桌面/服务器 GPU 栈，安卓端没有该运行时。
- **可参考的两处（有实据）**：
  1. `docs/zh/01-deploy/minicpmv/llamacpp-rocm7-deploy.md`：用的就是我方目录里那两件套 `MiniCPM-V-4_6-Q4_K_M.gguf` + `mmproj-model-f16.gguf`，推理走 `llama-mtmd-cli --mmproj` / `llama-server --mmproj`；其预编译包为 `lemonade-sdk/llamacpp-rocm` 的 **b1292**。
  2. MiniCPM-o 4.5 章节：`llama.cpp-omni` 一个模型带语音+视觉+TTS + 全双工 Web Demo，对应我方 `audio_native`/音频投影器槽位。
- 我**没有**逐篇读完 180 篇 md，只读了 README 全表 + MiniCPM-V 那一篇 + 章节结构。这一点如实标注。

---

## 5. 依据以上事实要改的三件事（按成本排序）

1. **思考三档**：把开/关扩成 none/low/high，映射 `enable_thinking` + 模板里的强度参数；非 Spark 模型自动退化。
2. **Spark 采样默认**：选中 Spark 时默认 temp 1.0 / top_p 0.95 / top_k 0，不套 Qwen 那套。
3. **空正文保护**：长度停止且正文为空 → 判为"思考吃光预算"，自动降档重试一次（依据 F14）。

## 6. 仍未验证（不猜）

- 我方 `libllama.so` 对应哪个 llama.cpp 提交；是否 ≥ b10829。
- 用户本地 `Spark-X2.6-4B-abliterated-Q6_K.gguf` 在真机上能否加载、出 token。
- `XHToken/llama.cpp` 与上游的 diff 规模（未取 compare）。
- 评测 SVG 中每个模型的具体分值（matplotlib 输出，未做坐标—模型映射）。
