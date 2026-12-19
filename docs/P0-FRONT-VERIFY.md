# P0-1 前台验收记录（0.3.4 → 0.3.5）

> 本文件是 0.3.5 时点记录，P0-2/P0-3/P0-4 的后续状态见 `docs/AUDIT-20261218.md`。

## 结论

P0-1 的核心链路已在真实主桌面、真实便携包、真实本地模型上跑通，不是测试脚本冒充：

- 0.3.4 设置保存：温度 0.7 → 0.71，界面返回“已保存 · 12:20:55”，`settings.json` 真实读回 `0.71`；恢复 0.7 后返回“已保存 · 12:21:03”。
- 0.3.4 工具链：`write_file` 与 `read_file` 均在前台显示“完成”；`p0-前台.txt` 真实落盘，内容 `P0 前台验收通过`，真实大小 21 字节。
- 0.3.4 发现的缺陷：回答把 21 字节写成“约 10 字节”，属于模型在没有工具数值时自行估算；同时 Markdown 表格以原始竖线显示。
- 0.3.5 修复后复验：同一任务在干净工作区 `D:\codeagent\tmp\p0-035-clean` 重跑，`read_file` 返回 `[文件 p0-前台.txt｜21 字节｜1 行]`，最终回答写“21 字节 / 1 行”；表格已渲染为真实表格。

## 0.3.5 包

- 路径：`D:\codeagent\pc\dist\AI码匠-0.3.5-win-x64.exe`
- 大小：339,122,803 字节
- SHA256：`B4AC223C368DC0AB5AC43E354F76E6E763F99CB6CD3E13121E5DC1186D1E6C9B`
- 启动后前台版本号：`v0.3.5`
- 测试：`D:\codeagent\pc\tmp\test-035.log`，`npm test` 全部通过
- 构建：`D:\codeagent\pc\tmp\build-035.log`

## 0.3.5 前台复验证据

- 截图：`C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\最终验收-034-p0\P0-035-前台工具链-完成.png`（791,708 字节）
- 会话 JSON：`C:\Users\Administrator\AppData\Roaming\AICoder\sessions\smxr2ge8k94da8c.json`
- 工具 `read_file` 原始结果：`[文件 p0-前台.txt｜21 字节｜1 行]\nP0 前台验收通过`
- 产物：`D:\codeagent\tmp\p0-035-clean\p0-前台.txt`，21 字节，1 行
- 工作区：`D:\codeagent\tmp\p0-035-clean`
- 模型：`Qwen3.5-4B.Q8_0.gguf`，端口 18080，ctx 16384
- 0.3.5 模型库前台复核：Qwen3.5-9B Q4 `5.29 GB · SHA256`、Q8 `9.53 GB · SHA256`、Qwen3.6-27B `15.66 GB · SHA256`、Embedding `614.4 MB · SHA256`；源文件链接均为固定提交。

## 停止 / 恢复前台测试

- 会话 JSON：`C:\Users\Administrator\AppData\Roaming\AICoder\sessions\smxr2lpqf7b2322.json`
- 发送长篇任务后点击停止，前台出现“已停止生成”，停止按钮恢复为发送按钮：`assistant.text = "已停止生成"`。
- 停止后立即发送“你好，请只回复‘恢复成功’”，模型正常返回“恢复成功”，不需要重启进程。

## 0.3.4 前台证据（修复前）

- 截图：`C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\最终验收-034-p0\P0-前台工具链-完成.png`（788,903 字节）
- 会话 JSON：`C:\Users\Administrator\AppData\Roaming\AICoder\sessions\smxr1vuxw7289c4.json`
- 产物：`D:\codeagent\tmp\p0-034-clean\p0-前台.txt`，21 字节
- 缺陷原文：`文件大小：约 10 字节`

## 仍未完成

- P0-2：尚未从 UI 真实下载 5,680,522,464 字节的 Qwen3.5-9B Q4，并核对最终 SHA256。
- P0-3：尚未在前台长对话中把 16K 顶满并触发 24K/32K 自动扩窗。
- P0-4：尚未完成 10 个关键工具和 0.3.3 媒体流水线的整包回归。
- 0.3.6 候选缺陷：设置“模型方案”页的 Qwen3.5-9B 卡片仍指向 `/resolve/main`，而“模型库”页已经是固定提交；本轮未改，避免再次重打包污染 0.3.5 证据。
