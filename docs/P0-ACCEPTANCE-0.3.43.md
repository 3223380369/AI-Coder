# P0 前台验收记录（0.3.43）

- 验收时间：2026-12-18 23:00–23:35
- 验收环境：Windows 10，i5-11400F / 15.9 GB RAM / GT 1010 2 GB
- 验收包：`dist/win-unpacked/resources/app`（打包目录直接运行，版本 0.3.43）
- 安装包：`dist/AI码匠-0.3.43-win-x64.exe`，389,911,569 字节，SHA-256 `1AA309C2A6924B237DBB2620EEE5B44A0EBB8D337C1EE67C12E8A2132317E9D0`

## 结论

四项 P0 全部通过真实前台链路验收，不是单元测试替代。

| 项 | 结果 | 关键证据 |
|---|---|---|
| P0-1 研究→改动闭环 | 通过 | 762 秒完成；真实产出 `p0-research-loop.js` 2,395 字节；台账 `tmxt4v1uh86b744` 关闭后计划 4/4 done、`next` 为空；A1 `verifiedBy=workspace`，A2 `verifiedBy=command` 且命令已回填；文件 `node --check` 退出码 0，自测 4 项（3 通过、1 项因无符号链接跳过）全部符合预期 |
| P0-2 16K 顶满自动扩窗 | 通过 | 32,034 字符 / 81,560 字节中文提示，发送前 `nCtx=16384`，发送后自动加载到 24,576；界面保留完整 32,046 字符用户消息，没有被截断；停止生成后窗口仍为 24,576 |
| P0-3 9B 长研究 | 通过 | Qwen3.5-9B Q4_K_M，16K；`deep_research` 416 秒完成；报告 4,566 字节；3 条网页来源 + 1 条本地证据；引用校验通过；批判性复核 0 条无证据断言 |
| P0-4 关键工具整包回归 | 通过 | 21 步、40 个已注册工具中的 10 类关键链路全部 `ok`；本地 TTS 生成 169,004 字节 WAV；图片 + TTS 合成 19,043 字节 MP4；台账关闭后 `plan=[done,done]`、`verifiedBy=command` |

## P0-1 细节

- 任务：联网搜索 Node.js `fs.statSync` 官方文档，并把结论落地成工作区文件。
- 工作区：`D:\codeagent\tmp\p0-043-bridge`
- 台账：`D:\codeagent\tmp\p0-043-ledger\tmxt4v1uh86b744`
- 产物：`p0-research-loop.js`，2,395 字节，导出 `fileSize(path)` 并附带自测。
- 独立复跑：`node --check` 退出码 0；`node p0-research-loop.js` 退出码 0。

本次同时验证了 0.3.41 修的两处台账缺陷：

1. 任务关闭后未失败的计划项自动收口，不再出现“任务 done、计划还 pending”。
2. 没有命令、只靠工作区文件变化通过的验收标为 `workspace`，不再冒充 `command`。
3. 0.3.43 追加：验收时实际执行的命令回填到验收项，消除“by=command 但 command 为空”。

遗留观察（不阻塞 P0）：本轮网页检索命中的是 GitHub 第三方仓库和 Node.js 中文镜像，没有直接命中 `nodejs.org` 官方文档页。研究链路和引用校验正常，但“官方文档”类查询的源质量还有提升空间。

## P0-2 细节

- 提示：32,034 字符，重复中文材料 + “请只回复两个字：收到”。
- 发送前：`models:status.chat.nCtx = 16384`。
- 发送后：自动重启模型到 `n_ctx_slot = 24576`，`models:status.chat.nCtx = 24576`。
- 界面消息：32,046 字符，首尾完整，没有“已按上下文预算截断”标记。
- 本次修复的三个真实缺陷：
  1. `runTurn` 在进入主循环前先 `fitMessages`，把超长用户消息按 45% 单条比例截断，导致后续 `contextNeeded` 永远看不到“需要扩窗”。已移除入口处裁剪，统一放到主循环“先扩窗、后裁剪”。
  2. 只允许扩一档，长材料扩一档仍装不下。改为最多连续 4 档，直到装得下或扩窗失败。
  3. Token 估算按字节/3 会把中文高估约 1.6 倍，32K 汉字被算成 27K tokens，24K 窗口明明够用却继续扩到 32K 或直接截断。改为中英文分开估算（中文 0.62 token/字，ASCII 1/3.6），32,000 汉字估算 19,840 tokens。
- 另修正 `fitMessages`：只有总成本仍超预算时才截断；最后一条用户消息按完整预算保留，不再套 45% 比例。

## P0-3 细节

- 模型：`D:\codeagent\dl\qwen3.5-9b\Qwen3.5-9B-Q4_K_M.gguf`，5,680,522,464 字节，16K 上下文。
- 提示：`深度研究：OpenAlex API 的官方文档地址是什么？它提供哪些核心检索能力？给出三条来源，300字以内。`
- 耗时：416 秒。
- 报告：`C:\Users\Administrator\AppData\Roaming\AICoder\research\20261218151349-深度研究-OpenAlex-API-的官方文档地址是什么-它提供哪些核心检索能力.md`
- 来源：`https://docs.openalex.org`、`https://github.com/ourresearch/openalex-docs`、`https://github.com/ourresearch/openalex-api-tutorials`，本地证据 `D:/codeagent/notes/openalex-local.md`。
- 引用校验通过；批判性复核 1 轮，无证据断言 0、矛盾 0、缺失视角 0。

## P0-4 细节

- 回归脚本：`D:\codeagent\tmp\p0-4-run.js`，直接加载打包目录 `core/toolbox.js`。
- 结果：`D:\codeagent\tmp\p0-4-result.json`，21 步，0 失败。
- 覆盖：`file_info`、`glob_files`、`grep_files`、`code_outline`、`project_index`、`security_audit`、`run_code`（独立片段 + 工作区脚本）、`run_tests`、`document_extract`、`binary_inspect`、`http_request`、`tts_file`、`media_probe`、`video_compose`、`task_ledger` start/checkpoint/verify/close/status。
- 媒体产物：`D:\codeagent\tmp\p0-041-tools\media\tts.wav`（169,004 字节）、`test.mp4`（19,043 字节）。
- 回归时关闭主模型后执行，避免 TTS 与 4B/9B 权重抢提交内存。

## 验证命令与日志

- 全量测试：`D:\codeagent\tmp\test-0.3.43.log`，54 项通过，0 失败。
- 审计：`D:\codeagent\tmp\audit-043.log`，288 个 JS、40 个工具、276 个设置字段通过。
- 结构体检：`D:\codeagent\tmp\structure-043.log`，121 个文件、0 个超过 100 KB、无循环依赖、无层边界违规。
- 打包：`D:\codeagent\tmp\build-0.3.43.log`，成功。
- P0-1 进度：`D:\codeagent\tmp\p0-1-043-progress.json`
- P0-2 进度：`D:\codeagent\tmp\p0-2-progress.json`
- P0-3 进度：`D:\codeagent\tmp\p0-3-progress.json`

## 未纳入本次 P0 的已知项

- 安装包仍未签名，未接自动更新/回滚（`signAndEditExecutable: false`，无 electron-updater）。
- APK 仍是 0.1.8，按用户要求暂缓。
- MCP 逐次审批、技能包 manifest、容器级沙箱、文件级影子 Git、独立进程哨兵仍在后续清单。
- 远程模型目录默认地址为空，尚未做公网大包下载验收。
- CUDA/ROCm/Metal 仍未在对应硬件实测；本机只有 Vulkan GT 1010。
