# Vulkan GPU 运行时真实验收（0.3.21）

## 结论

GPU 独立运行时包不是空壳：打包版已真实加载 `vulkan-b13412` 运行时，`--list-devices` 能识别显卡，模型进程实际带 `-ngl 25`（全部 25 层卸载到显卡），前台对话返回了预期内容。

这次只验证“运行时包 + 自动卸载层数 + 前台推理链路”，没有把 0.8B 小模型当成 4B 主模型的性能验收。

## 环境与设备

- 显卡：NVIDIA GeForce GT 1010，2181 MiB 显存，测试时空闲 1886 MiB。
- Vulkan 设备：`Vulkan0: NVIDIA GeForce GT 1010 (2181 MiB, 1886 MiB free)`。
- 运行时：`vulkan-b13412`，随包目录 `dist\win-unpacked\resources\app\runtime\packs\vulkan-b13412`。
- 官方压缩包：30,859,241 B，SHA256 `20351AB621622250A772884BD3D160818126B6066F291D1E34183F85267868CC`，安装时逐字节校验通过。
- 测试模型：`D:\codeagent\dl\Qwen3.5-0.8B-Q4_K_M.gguf`，532,517,120 B。只用它验证小显存下能否完整卸载，不代表主模型能力。

## 真实验证过程

1. 引擎页状态：`active = vulkan-b13412`，显卡可用，设备字符串为 `Vulkan0: NVIDIA GeForce GT 1010`；ROCm 因厂商不匹配被标为不支持，Metal 因平台不匹配被标为不支持。
2. 临时把主模型切到 0.8B、上下文 4096、关闭思考，启动打包版 `AI码匠.exe`。
3. 前台输入“只回复四个字：图形加速可用”。
4. 界面显示“模型已加载”“端口 18080”“ctx 4096”，回复为“图形加速可用”，状态“完成”。
5. 读取真实推理进程命令行，关键参数为：
   - `runtime\packs\vulkan-b13412\llama\llama-server.exe`
   - `-ngl 25`
   - `-c 4096`
   - `--reasoning off`
6. 推理日志记录 `model loaded`、`listening on http://localhost:18080`，本次生成 4 个 token。

## 结果边界

- 0.8B Q4 约 0.53GB，能完整放进 2GB 显卡；4B Q8 约 4.2GB，本机 2GB 显存不可能全量卸载。自动层数会按真实空闲显存计算，装不下就少卸或不卸，不会假装全在 GPU。
- 本机 GT 1010 的生成速度约 3 token/s，只说明这张卡的真实水平，不是产品上限。
- 目标机更换大显存显卡后，同一套 `-1` 自动层数逻辑会按新显存重新计算，不需要改代码。
- 测试后已恢复原设置：主模型 `Qwen3.5-4B.Q8_0`、上下文 16384、思考 auto；测试时下载到用户目录的重复 Vulkan 包已清理，正式运行时仍使用打包目录内的包。

## 证据文件

- `C:\Users\Administrator\AppData\Roaming\AICoder\logs\chat-2026-12-18T00-42-02-871Z.log`
- `C:\Users\Administrator\AppData\Roaming\AICoder\settings.json.bak-gputest`（测试前备份）
- 截图与前台结果来自打包版窗口，回复文本为“图形加速可用”。
