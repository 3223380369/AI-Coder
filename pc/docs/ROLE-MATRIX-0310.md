# 0.3.10 角色矩阵验收记录

日期：2026-12-17
产品：AI 码匠 Windows 桌面版
版本：0.3.10

## 交付物

- 安装包：`D:\codeagent\pc\dist\AI码匠-0.3.10-win-x64.exe`
- 字节数：339,164,729
- 解包运行版：`D:\codeagent\pc\dist\win-unpacked\AI码匠.exe`

## 角色矩阵范围

共 12 个角色：

`main` 主智能体、`search` 联网规划、`media` 辅助多模态、`vision` 视觉读取、`asr` 语音转写、`translate` 翻译、`music` 音乐理解、`embed` 向量嵌入、`rerank` 重排、`tts` 语音合成、`image` 图片生成、`musicgen` 音乐生成。

每个角色返回真实路径、文件是否存在、字节数、mmproj 是否存在、端口、当前运行态、回退关系和缺失原因。哈希仅在点击按钮时流式计算，不在打开设置页时读取大文件。

## 最终包真实数据

最终包“设置 → 专用模型”页显示：

- 汇总：`9 文件就绪 · 1 未配置 · 1 接口就绪 · 1 系统内置`
- 主智能体：`Qwen3.5-9B-Uncensored-Safetensors.i1-Q6_K.gguf`，6.85 GB，本地 llama.cpp
- 联网规划：`Fathom-Search-4B-q5_k_m.gguf`，2.79 GB，端口 18082
- 辅助多模态：`Qwen2.5-Omni-3B-Q4_K_M.gguf`，1.96 GB，mmproj 1.43 GB，端口 18081
- 视觉读取：`Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf`，1.80 GB，mmproj 805.6 MB，端口 18083
- 语音转写：`Qwen2.5-Omni-3B-Q4_K_M.gguf`，1.96 GB，mmproj 1.43 GB，端口 18084
- 翻译：`Qwen3.5-4B.Q8_0.gguf`，4.17 GB，端口 18085
- 音乐理解：`Qwen2.5-Omni-3B-Q4_K_M.gguf`，1.96 GB，mmproj 1.43 GB，端口 18086
- 向量嵌入：`bge-small-zh-v1.5-q8_0.gguf`，25.2 MB
- 重排：`Qwen3-Reranker-0.6B-causal.Q8_0.gguf`，609.5 MB，端口 18090
- 语音合成：Windows 系统语音，未接 OpenAI 兼容 API
- 图片生成：在线 pollinations 接口就绪；与视觉读取分开
- 音乐生成：未接 MusicGen / ACE-Step 服务，明确显示缺失原因

## 最终包前台操作与结果

在最终解包版上真实点击验证：

- 嵌入模型哈希按钮返回 `5A88D266870FBD27…`，与完整 SHA256 `5A88D266870FBD27C6F329DF60DE80E2D4CF3BBD5E6F080BD5C1B2E5ABB12039` 一致。
- 点击“自检专用模型”后，四个独立槽位全部真实加载并完成一次最小推理，结果直接显示在对应角色卡内：
  - 视觉读取：通过，端口 18083，9510 ms
  - 语音转写：通过，端口 18084，8623 ms
  - 翻译：通过，端口 18085，5944 ms
  - 音乐理解：通过，端口 18086，5376 ms
- 自检结束后没有残留 llama-server 进程。

## 本轮加载日志

- 视觉：`C:\Users\Administrator\AppData\Roaming\AICoder\logs\chat-2026-12-17T08-43-14-435Z.log`
  - `n_ctx_slot = 128000`
  - `loading model 'D:\codeagent\dl\vl\Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf'`
  - `loaded multimodal model ... mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf`
  - `listening on http://127.0.0.1:18083`
  - 完成一次 24 tokens 请求
- 语音：`chat-2026-12-17T08-43-24-770Z.log`
  - `n_ctx_slot = 32768`
  - `listening on http://127.0.0.1:18084`
- 翻译：`chat-2026-12-17T08-43-33-990Z.log`
  - `n_ctx_slot = 19456`
  - `listening on http://127.0.0.1:18085`
- 音乐理解：`chat-2026-12-17T08-43-40-412Z.log`
  - `n_ctx_slot = 32768`
  - `listening on http://127.0.0.1:18086`

## 自动化

- `npm test` 通过，包含 `engine-registry ok`、`role-matrix ok`。
- 日志：`D:\codeagent\pc\tmp\test-0310-final3.log`
- `npm run dist` 通过。
- 日志：`D:\codeagent\pc\tmp\build-0310-final3.log`

## 验收截图

`C:\Users\Administrator\Doubao\chats\2026-12-11\new-chat\最终验收-0310\0.3.10-最终包-12角色矩阵-自检通过.png`

## 边界与未完成

- 本机没有音乐生成服务，矩阵明确标为“未配置”，不伪造成功。
- 图片生成只验证到在线 pollinations 接口就绪，本轮未重新生成图片。
- 代码子任务的 planner/coder/reviewer 仍复用主模型；本轮未新增独立代码子模型槽位。
- 远程引擎只验证 OpenAI 兼容协议（含本地 mock SSE），未接真实厂商密钥。
- GPU 独立 engine pack 尚未实现；当前为 CPU llama.cpp + 远程 OpenAI 兼容引擎。
