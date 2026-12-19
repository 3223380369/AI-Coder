# 0.3.19 模型库语音/音乐包验收（2026-12-18）

## 结论

0.3.19 已把语音转写、语音合成、ACE-Step 音乐模型接入模型库，是真下载目录，不是只加说明文字。

- 模型库包数：4 → 8。
- 本机前台实测：`Qwen3.5-9B Q4_K_M` 显示“已安装 2/2”；`Qwen3-ASR-1.7B Q8_0`、`Qwen3-ASR-0.6B Q8_0`、`Qwen3-TTS-1.7B CustomVoice Q8_0` 均显示“已安装”。
- ACE-Step 1.5 尚未下完，模型库如实显示“未安装”，没有把 `.part` 当成完成。
- 模型库文件行改为按真实扫描路径的 basename 动态显示，不再使用固定展示文案；测试断言 `displayName` 与真实路径 basename 一致。
- 点击 ASR/TTS 的「填入设置」后，真实写入 `settings.json`：
  - `asrEngine=local`
  - `asrLocalModel=D:\codeagent\dl\asr\qwen3-asr-1.7b-q8_0.gguf`
  - `asrLocalModelDir=D:\codeagent\dl\asr`
  - `ttsEngine=local`
  - `ttsLocalModel=D:\codeagent\dl\tts\qwen3-tts-12hz-1.7b-customvoice-q8_0.gguf`
  - `ttsLocalModelDir=D:\codeagent\dl\tts`

## 模型库 UI 下载实测

- 从模型库直接点“下载”Qwen3-Embedding-0.6B Q8_0，进度从 0% 走到“已安装”，没有手工放文件。
- 落地文件：`D:\codeagent\dl\Qwen3-Embedding-0.6B-Q8_0.gguf`，639,150,592 B。
- 实际 SHA256：`06507C7B42688469C4E7298B0A1E16DEFF06CAF291CF0A5B278C308249C3E439`，与目录清单逐位一致。
- 下载完成后按钮从“下载”切为“填入设置”，说明模型库状态刷新和校验链路都真实走通。

## 新增模型包

| 包 | 角色 | 大小 | SHA256 |
| --- | --- | ---: | --- |
| Qwen3-ASR-1.7B Q8_0 | 语音转写 | 2,473,017,600 | `3bc2462eca3a3a8f56abcd860d0943ffdc0546547dde55a9d08589607d6f3936` |
| Qwen3-ASR-0.6B Q8_0 | 语音转写（低延迟） | 1,151,279,968 | `5c53bbb9a6b2ade85c16c290c560658ca18b78a23c323378528f1f945683fcbe` |
| Qwen3-TTS-1.7B CustomVoice Q8_0 | 语音合成 | 2,817,055,200 | `c8ac3f94b6e73f137c0e7ecc9270bc8faec7a476ff799b87e48844d1d0987ac3` |
| ACE-Step 1.5 Turbo Q8_0 | 音乐生成 | 6,185,468,096 | `1f0015f81c10a1182531e6207c7aeaa060b8cad3470a2f88daa3cb74ed636e63` |

下载地址全部指向 ModelScope `audio-cpp/audio.cpp-gguf` 的真实文件；`ace-step` 目标文件当前仍是 `.part`。

## 修复的实质问题

1. **“已安装”误判**
   旧逻辑只看文件大于 1MB。现在有精确字节数时必须完全一致；半截文件、同名旧版、分片缺失不再显示为已安装。

2. **9B mmproj 文件名不一致**
   目录写的 `mmproj-Qwen3.5-9B-F16.gguf` 与真实下载的 `mmproj-F16.gguf` 不一致，导致 9B 长期显示“1/2 个文件”。已改成真实文件名，前台显示“2/2”。

3. **模型扫描不认角色子目录**
   用户只配置 `D:\codeagent\dl` 时，`asr/tts/music` 下的文件不会被扫描。现在动态读取每个模型根目录的一级子目录，不写死目录名。

4. **远程目录丢字段**
   远程目录校验会保留 `runtime` 和 `engineFamily`，否则远程下发的 ASR/TTS 包会被当成旧的专用模型槽。

## 验证命令

```text
npm test
```

日志：`tmp/test-0319-catalog.log`。新增 `test/model-catalog-speech.test.js` 通过；全量测试通过。

前台运行包：`dist\win-unpacked\AI码匠.exe`，版本 `v0.3.19`。

0.3.19 便携安装包（动态文件名版）：`dist\AI码匠-0.3.19-win-x64.exe`，389,865,444 B，SHA256 `65291F9B6E5841C987B14B07B28871B522352A9AAAD4240FFE5F482AE251E6EF`。新包启动后模型库仍显示 8 个包，9B Q4 为 2/2，ASR/TTS 为已安装，文件行按真实 basename 动态显示。

## 还没完成

- ACE-Step 1.5 下载未完成，完成后还需真实生成一次音乐。
- 模型库 UI 大文件下载仍未从 UI 真下 5.68GB 做验收；9B 目前是脚本下载后模型库识别为已安装。
- TTS 克隆、ASR 词级时间戳/VAD 仍未接参数。
